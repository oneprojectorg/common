import { TestProjectsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { EntityType, profiles } from '@op/db/schema';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { NotFoundError, UnauthorizedError } from '../../utils';
import { assertProfileImageAccess } from '../profile/signProfileImageUploadUrl';
import { createProject } from './createProject';

const PIN = { lat: 40.7128, lng: -74.006 };

describe.concurrent('createProject', () => {
  it('creates a project from scratch that the organization stewards and nobody is a member of', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);

    const { project, steward } = await testData.createProject({
      data: {
        name: 'Community Garden',
        description: 'Plant trees on Main Street.',
        website: 'https://example.org/garden',
      },
    });

    expect(project).toMatchObject({
      processInstanceId: null,
      name: 'Community Garden',
      description: 'Plant trees on Main Street.',
      website: 'https://example.org/garden',
      headerImage: null,
      location: null,
      stewards: [
        {
          id: steward.profileId,
          type: EntityType.ORG,
          bio: null,
          avatarImage: null,
        },
      ],
    });
    expect(project.slug).toMatch(/^community-garden/);

    const [profile, members, stewardRows] = await Promise.all([
      db.query.profiles.findFirst({
        where: { id: project.profileId },
        columns: { type: true },
      }),
      db.query.profileUsers.findMany({
        where: { profileId: project.profileId },
      }),
      db.query.profileStewards.findMany({
        where: { profileId: project.profileId },
        columns: { stewardProfileId: true },
      }),
    ]);
    expect(profile?.type).toBe(EntityType.PROJECT);
    expect(members).toEqual([]);
    expect(stewardRows).toEqual([{ stewardProfileId: steward.profileId }]);
  });

  it('gives two projects with the same name different slugs', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const name = `Same name ${task.id}`;

    const { project: first, steward } = await testData.createProject({
      data: { name },
    });
    const { project: second } = await testData.createProject({
      steward,
      data: { name },
    });

    expect(second.name).toBe(first.name);
    expect(second.slug).not.toBe(first.slug);
  });

  it('writes the location onto the project profile', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);

    const { project } = await testData.createProject({
      data: { location: { ...PIN, address: '1 Main Street' } },
    });

    expect(project.location).toEqual({
      placeId: `project-location:${project.profileId}`,
      address: '1 Main Street',
      ...PIN,
    });
  });

  it('denies a Member of the steward organization and an Admin of another organization', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [steward, otherOrganization] = await Promise.all([
      testData.createStewardOrganization(),
      testData.createStewardOrganization(),
    ]);

    await expect(
      createProject({
        user: steward.member,
        data: {
          name: 'By a member',
          stewardProfileIds: [steward.profileId],
        },
      }),
    ).rejects.toThrow(UnauthorizedError);
    await expect(
      createProject({
        user: otherOrganization.admin,
        data: {
          name: 'By an outsider',
          stewardProfileIds: [steward.profileId],
        },
      }),
    ).rejects.toThrow(UnauthorizedError);

    const stewarded = await db.query.profileStewards.findMany({
      where: { stewardProfileId: steward.profileId },
    });
    expect(stewarded).toEqual([]);
  });

  it('makes every organization a steward when the caller is an Admin of each, and writes a repeated id once', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [first, second] = await Promise.all([
      testData.createStewardOrganization(),
      testData.createStewardOrganization(),
    ]);
    await testData.addOrganizationMember({
      user: first.admin,
      organizationId: second.organizationId,
      role: 'Admin',
    });

    const project = await createProject({
      user: first.admin,
      data: {
        name: 'Two stewards',
        stewardProfileIds: [first.profileId, second.profileId, first.profileId],
      },
    });
    testData.trackProject(project);

    expect(project.stewards).toHaveLength(2);
    expect(project.stewards).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: first.profileId }),
        expect.objectContaining({ id: second.profileId }),
      ]),
    );
    const stewardRows = await db.query.profileStewards.findMany({
      where: { profileId: project.profileId },
      columns: { stewardProfileId: true },
    });
    expect(stewardRows).toHaveLength(2);
  });

  it('refuses the whole request and writes nothing when the caller is a Member of one steward organization', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [first, second] = await Promise.all([
      testData.createStewardOrganization(),
      testData.createStewardOrganization(),
    ]);
    await testData.addOrganizationMember({
      user: first.admin,
      organizationId: second.organizationId,
      role: 'Member',
    });

    await expect(
      createProject({
        user: first.admin,
        data: {
          name: 'One refused steward',
          stewardProfileIds: [first.profileId, second.profileId],
        },
      }),
    ).rejects.toThrow(UnauthorizedError);

    const stewarded = await db.query.profileStewards.findMany({
      where: { stewardProfileId: { in: [first.profileId, second.profileId] } },
    });
    expect(stewarded).toEqual([]);
  });

  it("returns each steward organization's one-line description", async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const steward = await testData.createStewardOrganization();
    await db
      .update(profiles)
      .set({ bio: 'Plants trees.' })
      .where(eq(profiles.id, steward.profileId));

    const { project } = await testData.createProject({ steward });

    expect(project.stewards).toEqual([
      expect.objectContaining({ id: steward.profileId, bio: 'Plants trees.' }),
    ]);
  });

  it("refuses a steward that is an individual's profile or no profile", async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const user = await testData.createUser();
    const individual = await db.query.users.findFirst({
      where: { authUserId: user.id },
      columns: { profileId: true },
    });
    if (!individual?.profileId) {
      throw new Error(`User ${user.id} has no individual profile`);
    }

    await expect(
      createProject({
        user,
        data: {
          name: 'Personal',
          stewardProfileIds: [individual.profileId],
        },
      }),
    ).rejects.toThrow(NotFoundError);
    await expect(
      createProject({
        user,
        data: { name: 'Nobody', stewardProfileIds: [randomUUID()] },
      }),
    ).rejects.toThrow(NotFoundError);
  });

  it('lets the creator change the project cover image, and not an outsider', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [
      {
        project,
        steward: { admin: creator },
      },
      outsider,
    ] = await Promise.all([testData.createProject(), testData.createUser()]);

    await expect(
      assertProfileImageAccess({ user: creator, profileId: project.profileId }),
    ).resolves.toEqual({ isPersonalProfile: false });
    await expect(
      assertProfileImageAccess({
        user: outsider,
        profileId: project.profileId,
      }),
    ).rejects.toThrow(UnauthorizedError);
  });
});
