import {
  TestProfileUserDataManager,
  TestProjectsDataManager,
} from '@op/common/testing';
import { EntityType } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import { NotFoundError } from '../../utils';
import { getProject } from './getProject';

describe.concurrent('getProject', () => {
  it('returns the project and tells its creator they may manage it', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const creator = await testData.createUser();
    const project = await testData.createProject({
      user: creator,
      data: { description: 'A description.' },
    });

    const result = await getProject({ slug: project.slug, user: creator });

    expect(result).toEqual({
      ...project,
      access: { admin: true, update: true, delete: true },
    });
  });

  it('lets a non-member read the project but offers them no action', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [creator, outsider] = await Promise.all([
      testData.createUser(),
      testData.createUser(),
    ]);
    const project = await testData.createProject({ user: creator });

    const result = await getProject({ slug: project.slug, user: outsider });

    expect(result.id).toBe(project.id);
    expect(result.access).toEqual({
      admin: false,
      update: false,
      delete: false,
    });
  });

  it('treats a slug that names no project as not found', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const user = await testData.createUser();

    await expect(
      getProject({ slug: `no-such-project-${task.id}`, user }),
    ).rejects.toThrow(NotFoundError);
  });

  it('treats the slug of a profile that is not a project as not found', async ({
    task,
    onTestFinished,
  }) => {
    const profiles = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await profiles.createProfile({
      type: EntityType.ORG,
    });

    await expect(
      getProject({ slug: profile.slug, user: { id: adminUser.authUserId } }),
    ).rejects.toThrow(NotFoundError);
  });
});
