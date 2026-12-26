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

describeAccessTierGating('projects.removeStewards', {
  noJwt: accessTierGatingCell(
    'rejects no-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.noJwt();
      await expectFailsAccessTierGate(
        caller.projects.removeStewards(input()),
        'none',
      );
    },
  ),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(
        caller.projects.removeStewards(input()),
        'anon',
      );
    },
  ),

  userJwt: accessTierGatingCell(
    'rejects user-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectFailsAccessTierGate(
        caller.projects.removeStewards(input()),
        'user',
      );
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT caller past the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(caller.projects.removeStewards(input()));
    },
  ),
});

const getStewardProfileIds = async (profileId: string) =>
  (
    await db.query.profileStewards.findMany({
      where: { profileId },
      columns: { stewardProfileId: true },
    })
  ).map(({ stewardProfileId }) => stewardProfileId);

describe.concurrent('projects.removeStewards', () => {
  it('lets a project Admin remove an accepted and a pending steward', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const [accepted, pending] = await Promise.all([
      testData.addSteward({ project }),
      testData.addPendingSteward({ project }),
    ]);
    const caller = await callerFor(steward.admin);

    const result = await caller.projects.removeStewards({
      projectId: project.id,
      stewardProfileIds: [accepted.profileId, pending.profileId],
    });

    expect(result.stewards.map(({ id }) => id)).toEqual([steward.profileId]);
    const acceptedAdminCaller = await callerFor(accepted.admin);
    await expect(
      acceptedAdminCaller.projects.update({ projectId: project.id, name: 'x' }),
    ).rejects.toMatchObject({ cause: { statusCode: 403 } });
  });

  it('refuses to remove the last accepted steward, and removes nothing', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const pending = await testData.addPendingSteward({ project });
    const caller = await callerFor(steward.admin);

    await expect(
      caller.projects.removeStewards({
        projectId: project.id,
        stewardProfileIds: [steward.profileId],
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 400 } });
    await expect(
      caller.projects.removeStewards({
        projectId: project.id,
        stewardProfileIds: [steward.profileId, pending.profileId],
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 400 } });

    expect(await getStewardProfileIds(project.profileId)).toHaveLength(2);
  });

  it('lets the Admin of a pending organization decline, and of an accepted one leave', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const [accepted, pending] = await Promise.all([
      testData.addSteward({ project }),
      testData.addPendingSteward({ project }),
    ]);

    const pendingCaller = await callerFor(pending.admin);
    await pendingCaller.projects.removeStewards({
      projectId: project.id,
      stewardProfileIds: [pending.profileId],
    });

    const acceptedCaller = await callerFor(accepted.admin);
    const result = await acceptedCaller.projects.removeStewards({
      projectId: project.id,
      stewardProfileIds: [accepted.profileId],
    });

    expect(result.stewards.map(({ id }) => id)).toEqual([steward.profileId]);
  });

  it('keeps a removed link as a record that grants nothing, and lets the organization be asked again', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const accepted = await testData.addSteward({ project });
    const caller = await callerFor(steward.admin);

    await caller.projects.removeStewards({
      projectId: project.id,
      stewardProfileIds: [accepted.profileId],
    });

    const removedCaller = await callerFor(accepted.admin);
    await expect(
      removedCaller.projects.update({ projectId: project.id, name: 'x' }),
    ).rejects.toMatchObject({ cause: { statusCode: 403 } });
    const [removedLink] = await db.query.profileStewards.findMany({
      where: {
        profileId: project.profileId,
        stewardProfileId: accepted.profileId,
      },
      columns: { deletedAt: true, deletedByProfileId: true },
    });
    expect(removedLink?.deletedAt).not.toBeNull();
    expect(removedLink?.deletedByProfileId).toEqual(expect.any(String));

    const added = await caller.projects.addStewards({
      projectId: project.id,
      stewardProfileIds: [accepted.profileId],
    });

    expect(
      added.stewards.map(({ id, acceptedAt }) => [id, acceptedAt]),
    ).toEqual([
      [steward.profileId, expect.any(String)],
      [accepted.profileId, null],
    ]);
    expect(
      await db.query.profileStewards.findMany({
        where: {
          profileId: project.profileId,
          stewardProfileId: accepted.profileId,
        },
        columns: { deletedAt: true },
        orderBy: { createdAt: 'asc' },
      }),
    ).toEqual([{ deletedAt: expect.any(String) }, { deletedAt: null }]);
    await expect(
      testData.addPendingSteward({ project, steward: accepted }),
    ).rejects.toThrow();
  });

  it('keeps a declined ask as a removed record, which neither counts nor blocks a new ask', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const pending = await testData.addPendingSteward({ project });

    const pendingCaller = await callerFor(pending.admin);
    const result = await pendingCaller.projects.removeStewards({
      projectId: project.id,
      stewardProfileIds: [pending.profileId],
    });

    expect(result.stewards.map(({ id }) => id)).toEqual([steward.profileId]);
    await expect(
      pendingCaller.projects.acceptStewardships({
        projectId: project.id,
        stewardProfileIds: [pending.profileId],
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 404 } });
    await expect(
      pendingCaller.projects.removeStewards({
        projectId: project.id,
        stewardProfileIds: [pending.profileId],
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 404 } });
    expect(await getStewardProfileIds(project.profileId)).toHaveLength(2);
  });

  it('counts live links only when it keeps the last accepted steward', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const accepted = await testData.addSteward({ project });
    const caller = await callerFor(steward.admin);

    await caller.projects.removeStewards({
      projectId: project.id,
      stewardProfileIds: [accepted.profileId],
    });

    await expect(
      caller.projects.removeStewards({
        projectId: project.id,
        stewardProfileIds: [steward.profileId],
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 400 } });
  });

  it('refuses all when one organization is not the caller’s to remove', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project } = await testData.createProject();
    const [first, second] = await Promise.all([
      testData.addPendingSteward({ project }),
      testData.addPendingSteward({ project }),
    ]);
    const caller = await callerFor(first.admin);

    await expect(
      caller.projects.removeStewards({
        projectId: project.id,
        stewardProfileIds: [first.profileId, second.profileId],
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 403 } });

    expect(await getStewardProfileIds(project.profileId)).toHaveLength(3);
  });

  it('refuses a Member of a steward organization', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const accepted = await testData.addSteward({ project });

    for (const user of [steward.member, accepted.member]) {
      const caller = await callerFor(user);
      await expect(
        caller.projects.removeStewards({
          projectId: project.id,
          stewardProfileIds: [accepted.profileId],
        }),
      ).rejects.toMatchObject({ cause: { statusCode: 403 } });
    }
  });

  it('refuses a link that does not exist', async ({ task, onTestFinished }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [{ project, steward }, other] = await Promise.all([
      testData.createProject(),
      testData.createStewardOrganization(),
    ]);
    const caller = await callerFor(steward.admin);

    await expect(
      caller.projects.removeStewards({
        projectId: project.id,
        stewardProfileIds: [other.profileId],
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 404 } });
  });
});
