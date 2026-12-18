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
    const creator = await testData.createUser();
    const project = await testData.createProject({
      user: creator,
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
    const creator = await testData.createUser();
    const project = await testData.createProject({
      user: creator,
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
    const creator = await testData.createUser();
    const project = await testData.createProject({
      user: creator,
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
    const creator = await testData.createUser();
    const project = await testData.createProject({
      user: creator,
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

  it('denies a member who may only read the project', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const creator = await testData.createUser();
    const project = await testData.createProject({ user: creator });
    const reader = await testData.addReadOnlyMember({ project });

    await expect(
      updateProject({
        user: reader,
        data: { projectId: project.id, name: 'Renamed by a reader' },
      }),
    ).rejects.toThrow(UnauthorizedError);
  });

  it('denies a user who is not a member of the project', async ({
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
      updateProject({
        user: outsider,
        data: { projectId: project.id, name: 'Taken over' },
      }),
    ).rejects.toThrow(UnauthorizedError);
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
