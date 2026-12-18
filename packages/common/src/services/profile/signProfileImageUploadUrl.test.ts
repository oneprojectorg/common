import { TestProjectsDataManager } from '@op/common/testing';
import { describe, expect, it } from 'vitest';

import { UnauthorizedError } from '../../utils';
import { assertProfileImageAccess } from './signProfileImageUploadUrl';

describe.concurrent('assertProfileImageAccess on a project', () => {
  it('lets an Admin of a steward organization change the images', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();

    await expect(
      assertProfileImageAccess({
        user: steward.admin,
        profileId: project.profileId,
      }),
    ).resolves.toEqual({ isPersonalProfile: false });
  });

  it('lets an Admin of a second steward organization change the images', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project } = await testData.createProject();
    const secondSteward = await testData.addSteward({ project });

    await expect(
      assertProfileImageAccess({
        user: secondSteward.admin,
        profileId: project.profileId,
      }),
    ).resolves.toEqual({ isPersonalProfile: false });
  });

  it('refuses a Member of the steward organization', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();

    await expect(
      assertProfileImageAccess({
        user: steward.member,
        profileId: project.profileId,
      }),
    ).rejects.toThrow(UnauthorizedError);
  });

  it('refuses an Admin of an organization that does not steward the project', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [{ project }, otherOrganization] = await Promise.all([
      testData.createProject(),
      testData.createStewardOrganization(),
    ]);

    await expect(
      assertProfileImageAccess({
        user: otherOrganization.admin,
        profileId: project.profileId,
      }),
    ).rejects.toThrow(UnauthorizedError);
  });

  it('refuses a user removed from the steward organization', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();

    await testData.removeFromOrganization({
      user: steward.admin,
      organizationId: steward.organizationId,
    });

    await expect(
      assertProfileImageAccess({
        user: steward.admin,
        profileId: project.profileId,
      }),
    ).rejects.toThrow(UnauthorizedError);
  });

  it('lets a direct member with profile UPDATE change the images', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project } = await testData.createProject();
    const directAdmin = await testData.addDirectMember({
      project,
      role: 'Admin',
    });

    await expect(
      assertProfileImageAccess({
        user: directAdmin,
        profileId: project.profileId,
      }),
    ).resolves.toEqual({ isPersonalProfile: false });
  });
});
