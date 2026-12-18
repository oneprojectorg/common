import { TestProjectsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { EntityType } from '@op/db/schema';
import { permission } from 'access-zones';
import { describe, expect, it } from 'vitest';

import { UnauthorizedError } from '../../utils';
import { assertProfileAccess } from '../assert';
import { assertProfileImageAccess } from '../profile/signProfileImageUploadUrl';

const PIN = { lat: 40.7128, lng: -74.006 };

describe.concurrent('createProject', () => {
  it('creates a project from scratch with its creator as owner and admin', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const creator = await testData.createUser();

    const project = await testData.createProject({
      user: creator,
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
    });
    expect(project.slug).toMatch(/^community-garden/);

    const [profile, membership] = await Promise.all([
      db.query.profiles.findFirst({
        where: { id: project.profileId },
        columns: { type: true },
      }),
      db.query.profileUsers.findFirst({
        where: { profileId: project.profileId, authUserId: creator.id },
        columns: { isOwner: true },
      }),
    ]);
    expect(profile?.type).toBe(EntityType.PROJECT);
    expect(membership?.isOwner).toBe(true);

    await expect(
      assertProfileAccess({
        user: creator,
        profileId: project.profileId,
        permissions: { profile: permission.ADMIN },
      }),
    ).resolves.not.toHaveLength(0);
  });

  it('gives two projects with the same name different slugs', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const creator = await testData.createUser();
    const name = `Same name ${task.id}`;

    const first = await testData.createProject({
      user: creator,
      data: { name },
    });
    const second = await testData.createProject({
      user: creator,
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
    const creator = await testData.createUser();

    const project = await testData.createProject({
      user: creator,
      data: { location: { ...PIN, address: '1 Main Street' } },
    });

    expect(project.location).toEqual({
      placeId: `project-location:${project.profileId}`,
      address: '1 Main Street',
      ...PIN,
    });
  });

  it('lets only the creator change the project cover image', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [creator, outsider] = await Promise.all([
      testData.createUser(),
      testData.createUser(),
    ]);
    const project = await testData.createProject({ user: creator });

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
