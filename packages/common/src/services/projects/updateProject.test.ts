import { TestProjectsDataManager } from '@op/common/testing';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { NotFoundError, UnauthorizedError } from '../../utils';
import { updateProject } from './updateProject';

describe.concurrent('updateProject', () => {
  it('renames the project and keeps its slug', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const {
      project,
      steward: { admin: creator },
    } = await testData.createProject({
      data: { description: 'Old.', website: 'https://example.org' },
    });

    const updated = await updateProject({
      user: creator,
      data: {
        projectId: project.id,
        name: 'New name',
        description: null,
      },
    });

    expect(updated).toMatchObject({
      id: project.id,
      name: 'New name',
      slug: project.slug,
      description: null,
      website: 'https://example.org',
    });
  });

  it('replaces the location, then clears it', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const {
      project,
      steward: { admin: creator },
    } = await testData.createProject({
      data: { location: { lat: 1, lng: 2, address: 'First place' } },
    });
    const placeId = `test-place-${randomUUID()}`;
    testData.trackPlaceId(placeId);

    const moved = await updateProject({
      user: creator,
      data: {
        projectId: project.id,
        location: {
          lat: 10.5,
          lng: 20.5,
          placeId,
          placeLat: 10,
          placeLng: 20,
          address: 'Second place',
        },
      },
    });
    expect(moved.location).toEqual({
      placeId,
      address: 'Second place',
      lat: 10,
      lng: 20,
    });

    const cleared = await updateProject({
      user: creator,
      data: { projectId: project.id, location: null },
    });
    expect(cleared.location).toBeNull();
  });

  it('keeps the location when the update leaves it out', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const {
      project,
      steward: { admin: creator },
    } = await testData.createProject({
      data: { location: { lat: 1, lng: 2 } },
    });

    const updated = await updateProject({
      user: creator,
      data: { projectId: project.id, name: 'Renamed' },
    });

    expect(updated.location).toEqual(project.location);
  });

  it('clears the website and keeps the other fields on a partial update', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const {
      project,
      steward: { admin: creator },
    } = await testData.createProject({
      data: { description: 'Kept.', website: 'https://example.org' },
    });

    const renamed = await updateProject({
      user: creator,
      data: { projectId: project.id, name: 'Only the name' },
    });
    expect(renamed).toMatchObject({
      name: 'Only the name',
      description: 'Kept.',
      website: 'https://example.org',
    });
    expect(String(renamed.updatedAt) > String(project.updatedAt)).toBe(true);

    const withoutWebsite = await updateProject({
      user: creator,
      data: { projectId: project.id, website: null },
    });
    expect(withoutWebsite).toMatchObject({
      name: 'Only the name',
      description: 'Kept.',
      website: null,
    });
  });

  it('denies a Member of the steward organization and a direct reader', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const reader = await testData.addDirectMember({ project, role: 'Member' });

    for (const user of [steward.member, reader]) {
      await expect(
        updateProject({
          user,
          data: { projectId: project.id, name: 'Renamed by a reader' },
        }),
      ).rejects.toThrow(UnauthorizedError);
    }
  });

  it('denies an Admin of an organization that does not steward the project', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [{ project }, otherOrganization, outsider] = await Promise.all([
      testData.createProject(),
      testData.createStewardOrganization(),
      testData.createUser(),
    ]);

    for (const user of [otherOrganization.admin, outsider]) {
      await expect(
        updateProject({
          user,
          data: { projectId: project.id, name: 'Taken over' },
        }),
      ).rejects.toThrow(UnauthorizedError);
    }
  });

  it('lets an Admin of a second steward and a direct Admin update the project', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project } = await testData.createProject();
    const [secondSteward, directAdmin] = await Promise.all([
      testData.addSteward({ project }),
      testData.addDirectMember({ project, role: 'Admin' }),
    ]);

    await expect(
      updateProject({
        user: secondSteward.admin,
        data: { projectId: project.id, name: 'By the second steward' },
      }),
    ).resolves.toMatchObject({ name: 'By the second steward' });
    await expect(
      updateProject({
        user: directAdmin,
        data: { projectId: project.id, name: 'By a direct Admin' },
      }),
    ).resolves.toMatchObject({ name: 'By a direct Admin' });
  });

  it('treats an unknown project id as not found', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const user = await testData.createUser();

    await expect(
      updateProject({
        user,
        data: { projectId: randomUUID(), name: 'Nothing' },
      }),
    ).rejects.toThrow(NotFoundError);
  });
});
