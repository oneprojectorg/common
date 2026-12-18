import { TestProjectsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { NotFoundError, UnauthorizedError } from '../../utils';
import { deleteProject } from './deleteProject';

describe.concurrent('deleteProject', () => {
  it('deletes the project with its profile', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const creator = await testData.createUser();
    const project = await testData.createProject({
      user: creator,
      data: { location: { lat: 1, lng: 2 } },
    });

    await expect(
      deleteProject({ user: creator, projectId: project.id }),
    ).resolves.toEqual({ id: project.id, profileId: project.profileId });

    const [projectRow, profileRow, locationLink] = await Promise.all([
      db.query.projects.findFirst({ where: { id: project.id } }),
      db.query.profiles.findFirst({ where: { id: project.profileId } }),
      db.query.profilesLocations.findFirst({
        where: { profileId: project.profileId },
      }),
    ]);
    expect(projectRow).toBeUndefined();
    expect(profileRow).toBeUndefined();
    expect(locationLink).toBeUndefined();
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
      deleteProject({ user: outsider, projectId: project.id }),
    ).rejects.toThrow(UnauthorizedError);

    const projectRow = await db.query.projects.findFirst({
      where: { id: project.id },
    });
    expect(projectRow).toBeDefined();
  });

  it('treats an unknown project id as not found', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const user = await testData.createUser();

    await expect(
      deleteProject({ user, projectId: randomUUID() }),
    ).rejects.toThrow(NotFoundError);
  });
});
