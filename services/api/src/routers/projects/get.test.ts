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
  it('returns the project with its stewards and what the caller may do on it', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [{ project, steward }, outsider] = await Promise.all([
      testData.createProject(),
      testData.createUser(),
    ]);
    const [adminCaller, memberCaller, outsiderCaller] = await Promise.all([
      createAuthenticatedCaller(steward.admin.email ?? ''),
      createAuthenticatedCaller(steward.member.email ?? ''),
      createAuthenticatedCaller(outsider.email ?? ''),
    ]);

    const [asAdmin, asMember, asOutsider] = await Promise.all([
      adminCaller.projects.get({ slug: project.slug }),
      memberCaller.projects.get({ slug: project.slug }),
      outsiderCaller.projects.get({ slug: project.slug }),
    ]);

    expect(asAdmin).toMatchObject({
      id: project.id,
      slug: project.slug,
      stewards: [
        { id: steward.profileId, type: 'org', bio: null, avatarImage: null },
      ],
      access: { update: true, delete: true, admin: true },
    });
    expect(asMember.access).toEqual({
      update: false,
      delete: false,
      admin: false,
    });
    expect(asOutsider.access).toEqual({
      update: false,
      delete: false,
      admin: false,
    });
  });
});
