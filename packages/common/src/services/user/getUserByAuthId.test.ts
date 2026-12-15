import { TestProfileUserDataManager } from '@op/common/testing';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { getUserByAuthId } from './index';

describe.concurrent('getUserByAuthId', () => {
  it('given an unknown auth user, when looked up, then nothing is returned', async () => {
    await expect(
      getUserByAuthId({ authUserId: randomUUID() }),
    ).resolves.toBeUndefined();
  });

  it('given a standalone user, when looked up without permissions, then the row carries the account and its profile', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { authUserId, email } = await testData.createStandaloneUser();

    const user = await getUserByAuthId({ authUserId });

    expect(user).toMatchObject({ authUserId, email });
    expect(user?.profile).not.toBeNull();
    expect(user?.organizationUsers).toEqual([]);
  });

  it('given a profile admin, when looked up with permissions, then each profile membership carries computed permissions', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { adminUser } = await testData.createProfile();

    const user = await getUserByAuthId({
      authUserId: adminUser.authUserId,
      includePermissions: true,
    });

    expect(user?.authUserId).toBe(adminUser.authUserId);
    const membership = user?.profileUsers?.find(
      (profileUser) => profileUser.id === adminUser.profileUserId,
    );
    expect(membership).toBeDefined();
    expect(membership?.permissions).toBeDefined();
  });
});
