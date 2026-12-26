import { TestProjectsDataManager } from '@op/common/testing';
import type { User } from '@op/supabase/lib';
import { describe, expect, it } from 'vitest';

import {
  registerResourcesCleanup,
  resourceExists,
} from '../../test/helpers/resourcesTestUtils';
import { createAuthenticatedCaller } from '../../test/supabase-utils';

const PUBLIC_URL = 'https://example.com/article';
const UNAUTHORIZED = { cause: { name: 'UnauthorizedError' } };

const callerFor = (user: User) => {
  if (!user.email) {
    throw new Error(`User ${user.id} has no email`);
  }
  return createAuthenticatedCaller(user.email);
};

describe.concurrent('resources on a project profile', () => {
  it('lets an Admin of the steward organization add, change and delete a link', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    registerResourcesCleanup(onTestFinished, [project.profileId]);
    const adminCaller = await callerFor(steward.admin);

    const link = await adminCaller.resources.createLink({
      target: { kind: 'profile', profileId: project.profileId },
      title: 'Plan',
      linkUrl: PUBLIC_URL,
    });
    const updated = await adminCaller.resources.update({
      id: link.id,
      data: { title: 'Plan v2' },
    });
    expect(updated.title).toBe('Plan v2');

    await adminCaller.resources.delete({ id: link.id });
    expect(await resourceExists(link.id)).toBe(false);
  });

  it('refuses a link, a collection and a change from a Member of the steward organization and a non-member', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [{ project, steward }, nonMember] = await Promise.all([
      testData.createProject(),
      testData.createUser(),
    ]);
    registerResourcesCleanup(onTestFinished, [project.profileId]);
    const link = await (
      await callerFor(steward.admin)
    ).resources.createLink({
      target: { kind: 'profile', profileId: project.profileId },
      title: 'Plan',
      linkUrl: PUBLIC_URL,
    });

    for (const user of [steward.member, nonMember]) {
      const caller = await callerFor(user);
      await expect(
        caller.resources.createLink({
          target: { kind: 'profile', profileId: project.profileId },
          title: 'Not allowed',
          linkUrl: PUBLIC_URL,
        }),
      ).rejects.toMatchObject(UNAUTHORIZED);
      await expect(
        caller.resources.collections.create({
          profileId: project.profileId,
          name: 'Not allowed',
        }),
      ).rejects.toMatchObject(UNAUTHORIZED);
      await expect(
        caller.resources.update({
          id: link.id,
          data: { title: 'Not allowed' },
        }),
      ).rejects.toMatchObject(UNAUTHORIZED);
      await expect(
        caller.resources.delete({ id: link.id }),
      ).rejects.toMatchObject(UNAUTHORIZED);
    }
  });
});
