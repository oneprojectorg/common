import { TestProjectsDataManager } from '@op/common/testing';
import { describe, expect, it } from 'vitest';

import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../test/helpers/gating';
import { createAuthenticatedCaller } from '../../test/supabase-utils';

describeAccessTierGating('projects.get', {
  noJwt: accessTierGatingCell(
    'rejects no-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.noJwt();
      await expectFailsAccessTierGate(
        caller.projects.get({ slug: 'x' }),
        'none',
      );
    },
  ),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(
        caller.projects.get({ slug: 'x' }),
        'anon',
      );
    },
  ),

  userJwt: accessTierGatingCell(
    'rejects user-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectFailsAccessTierGate(
        caller.projects.get({ slug: 'x' }),
        'user',
      );
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT caller past the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(caller.projects.get({ slug: 'x' }));
    },
  ),
});

describe.concurrent('projects.get', () => {
  it('returns the project with what the caller may do on it', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [creator, outsider] = await Promise.all([
      testData.createUser(),
      testData.createUser(),
    ]);
    const project = await testData.createProject({ user: creator });
    const [creatorCaller, outsiderCaller] = await Promise.all([
      createAuthenticatedCaller(creator.email ?? ''),
      createAuthenticatedCaller(outsider.email ?? ''),
    ]);

    const [asCreator, asOutsider] = await Promise.all([
      creatorCaller.projects.get({ slug: project.slug }),
      outsiderCaller.projects.get({ slug: project.slug }),
    ]);

    expect(asCreator).toMatchObject({
      id: project.id,
      slug: project.slug,
      access: { admin: true, update: true, delete: true },
    });
    expect(asOutsider.access).toEqual({
      admin: false,
      update: false,
      delete: false,
    });
  });
});
