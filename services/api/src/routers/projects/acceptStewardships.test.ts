import { getCurrentProfileId } from '@op/common';
import { TestProjectsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import type { User } from '@op/supabase/lib';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../test/helpers/gating';
import { createAuthenticatedCaller } from '../../test/supabase-utils';

const callerFor = (user: User) => {
  if (!user.email) {
    throw new Error(`User ${user.id} has no email`);
  }
  return createAuthenticatedCaller(user.email);
};

const input = () => ({
  projectId: randomUUID(),
  stewardProfileIds: [randomUUID()],
});

describeAccessTierGating('projects.acceptStewardships', {
  noJwt: accessTierGatingCell(
    'rejects no-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.noJwt();
      await expectFailsAccessTierGate(
        caller.projects.acceptStewardships(input()),
        'none',
      );
    },
  ),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(
        caller.projects.acceptStewardships(input()),
        'anon',
      );
    },
  ),

  userJwt: accessTierGatingCell(
    'rejects user-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectFailsAccessTierGate(
        caller.projects.acceptStewardships(input()),
        'user',
      );
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT caller past the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(
        caller.projects.acceptStewardships(input()),
      );
    },
  ),
});

describe.concurrent('projects.acceptStewardships', () => {
  it('gives a pending steward no access, and access once its Admin accepts', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project } = await testData.createProject();
    const pending = await testData.addPendingSteward({ project });
    const caller = await callerFor(pending.admin);

    await expect(
      caller.projects.update({ projectId: project.id, name: 'Too early' }),
    ).rejects.toMatchObject({ cause: { statusCode: 403 } });
    await expect(
      caller.posts.createPost({
        content: 'Too early.',
        profileId: project.profileId,
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 403 } });
    expect((await caller.projects.get({ slug: project.slug })).access).toEqual({
      update: false,
      delete: false,
      admin: false,
      setUpdateCadence: false,
    });
    expect(
      await caller.projects.list({ stewardProfileId: pending.profileId }),
    ).toEqual({ items: [], next: null, total: 0 });
    expect(
      await caller.projects.list({ stewardedByCallerOrganizations: true }),
    ).toEqual({ items: [], next: null, total: 0 });

    const result = await caller.projects.acceptStewardships({
      projectId: project.id,
      stewardProfileIds: [pending.profileId],
    });

    expect(result.stewards.map(({ id }) => id)).toEqual([
      expect.any(String),
      pending.profileId,
    ]);
    expect(result.stewards.every(({ acceptedAt }) => acceptedAt !== null)).toBe(
      true,
    );
    const link = await db.query.profileStewards.findFirst({
      where: {
        profileId: project.profileId,
        stewardProfileId: pending.profileId,
      },
      columns: { acceptedByProfileId: true },
    });
    expect(link?.acceptedByProfileId).toBe(
      await getCurrentProfileId(pending.admin.id),
    );
    await expect(
      caller.projects.update({ projectId: project.id, name: 'Accepted' }),
    ).resolves.toMatchObject({ name: 'Accepted' });
    const listed = await caller.projects.list({
      stewardProfileId: pending.profileId,
    });
    expect(listed.items.map(({ id }) => id)).toEqual([project.id]);
  });

  it('leaves an accepted link as it is', async ({ task, onTestFinished }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const caller = await callerFor(steward.admin);
    const before = await caller.projects.get({ slug: project.slug });

    const result = await caller.projects.acceptStewardships({
      projectId: project.id,
      stewardProfileIds: [steward.profileId],
    });

    expect(result.stewards).toEqual(before.stewards);
  });

  it('refuses a link that does not exist', async ({ task, onTestFinished }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [{ project }, other] = await Promise.all([
      testData.createProject(),
      testData.createStewardOrganization(),
    ]);
    const caller = await callerFor(other.admin);

    await expect(
      caller.projects.acceptStewardships({
        projectId: project.id,
        stewardProfileIds: [other.profileId],
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 404 } });
  });

  it('refuses a Member of the organization, and a project Admin of another organization', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const pending = await testData.addPendingSteward({ project });

    for (const user of [pending.member, steward.admin]) {
      const caller = await callerFor(user);
      await expect(
        caller.projects.acceptStewardships({
          projectId: project.id,
          stewardProfileIds: [pending.profileId],
        }),
      ).rejects.toMatchObject({ cause: { statusCode: 403 } });
    }
  });
});
