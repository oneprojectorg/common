import { TestProjectsDataManager } from '@op/common/testing';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../test/helpers/gating';
import { createAuthenticatedCaller } from '../../test/supabase-utils';

describeAccessTierGating('projects.delete', {
  noJwt: accessTierGatingCell(
    'rejects no-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.noJwt();
      await expectFailsAccessTierGate(
        caller.projects.delete({ projectId: randomUUID() }),
        'none',
      );
    },
  ),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(
        caller.projects.delete({ projectId: randomUUID() }),
        'anon',
      );
    },
  ),

  userJwt: accessTierGatingCell(
    'rejects user-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectFailsAccessTierGate(
        caller.projects.delete({ projectId: randomUUID() }),
        'user',
      );
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT caller past the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(
        caller.projects.delete({ projectId: randomUUID() }),
      );
    },
  ),
});

describe.concurrent('projects.delete', () => {
  it('deletes the project and returns its id', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const creator = await testData.createUser();
    const project = await testData.createProject({ user: creator });
    const caller = await createAuthenticatedCaller(creator.email ?? '');

    await expect(
      caller.projects.delete({ projectId: project.id }),
    ).resolves.toEqual({ id: project.id });
    await expect(
      caller.projects.get({ slug: project.slug }),
    ).rejects.toMatchObject({ cause: { statusCode: 404 } });
  });

  it('answers 404 for an unknown project', async ({ task, onTestFinished }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const user = await testData.createUser();
    const caller = await createAuthenticatedCaller(user.email ?? '');

    await expect(
      caller.projects.delete({ projectId: randomUUID() }),
    ).rejects.toMatchObject({ cause: { statusCode: 404 } });
  });
});
