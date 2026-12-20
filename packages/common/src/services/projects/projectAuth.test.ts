import { TestProjectsDataManager } from '@op/common/testing';
import { checkPermission, permission } from 'access-zones';
import { describe, expect, it } from 'vitest';

import { UnauthorizedError } from '../../utils';
import { assertProjectAccess, getProjectAccessRoles } from './projectAuth';

const canUpdate = async ({
  user,
  profileId,
}: Parameters<typeof getProjectAccessRoles>[0]) =>
  checkPermission(
    { profile: permission.UPDATE },
    await getProjectAccessRoles({ user, profileId }),
  );

describe.concurrent('getProjectAccessRoles', () => {
  it('gives an Admin of the steward organization every bit and a Member only read', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();

    const [adminRoles, memberRoles] = await Promise.all([
      getProjectAccessRoles({
        user: steward.admin,
        profileId: project.profileId,
      }),
      getProjectAccessRoles({
        user: steward.member,
        profileId: project.profileId,
      }),
    ]);

    expect(checkPermission({ profile: permission.ADMIN }, adminRoles)).toBe(
      true,
    );
    expect(checkPermission({ profile: permission.READ }, memberRoles)).toBe(
      true,
    );
    expect(checkPermission({ profile: permission.UPDATE }, memberRoles)).toBe(
      false,
    );
  });

  it('gives an Admin of another organization and an anonymous caller nothing', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [{ project }, otherOrganization] = await Promise.all([
      testData.createProject(),
      testData.createStewardOrganization(),
    ]);

    await expect(
      getProjectAccessRoles({
        user: otherOrganization.admin,
        profileId: project.profileId,
      }),
    ).resolves.toEqual([]);
    await expect(
      getProjectAccessRoles({ profileId: project.profileId }),
    ).resolves.toEqual([]);
  });

  it('lets an Admin of either of two steward organizations update the project', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const secondSteward = await testData.addSteward({ project });

    await expect(
      canUpdate({ user: steward.admin, profileId: project.profileId }),
    ).resolves.toBe(true);
    await expect(
      canUpdate({ user: secondSteward.admin, profileId: project.profileId }),
    ).resolves.toBe(true);
    await expect(
      canUpdate({ user: secondSteward.member, profileId: project.profileId }),
    ).resolves.toBe(false);
  });

  it('keeps the roles of a direct member of the project', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project } = await testData.createProject();
    const [directAdmin, directReader] = await Promise.all([
      testData.addDirectMember({ project, role: 'Admin' }),
      testData.addDirectMember({ project, role: 'Member' }),
    ]);

    await expect(
      canUpdate({ user: directAdmin, profileId: project.profileId }),
    ).resolves.toBe(true);
    await expect(
      canUpdate({ user: directReader, profileId: project.profileId }),
    ).resolves.toBe(false);
  });
});

describe.concurrent('assertProjectAccess', () => {
  it('denies an Admin who leaves the steward organization', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const input = {
      user: steward.admin,
      projectId: project.id,
      permissions: { profile: permission.UPDATE },
    };

    await expect(assertProjectAccess(input)).resolves.toEqual({
      id: project.id,
      profileId: project.profileId,
      processInstanceId: null,
    });

    await testData.removeFromOrganization({
      user: steward.admin,
      organizationId: steward.organizationId,
    });

    await expect(assertProjectAccess(input)).rejects.toThrow(UnauthorizedError);
  });
});
