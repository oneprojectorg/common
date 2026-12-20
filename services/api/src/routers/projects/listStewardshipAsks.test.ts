import { getCurrentProfileId } from '@op/common';
import { TestProjectsDataManager } from '@op/common/testing';
import type { User } from '@op/supabase/lib';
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

describeAccessTierGating('projects.listStewardshipAsks', {
  noJwt: accessTierGatingCell(
    'rejects no-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.noJwt();
      await expectFailsAccessTierGate(
        caller.projects.listStewardshipAsks({}),
        'none',
      );
    },
  ),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(
        caller.projects.listStewardshipAsks({}),
        'anon',
      );
    },
  ),

  userJwt: accessTierGatingCell(
    'rejects user-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectFailsAccessTierGate(
        caller.projects.listStewardshipAsks({}),
        'user',
      );
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT caller past the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(caller.projects.listStewardshipAsks({}));
    },
  ),
});

describe.concurrent('projects.listStewardshipAsks', () => {
  it('lists an ask to an organization the caller answers for, until it is answered', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [{ project, steward }, asked] = await Promise.all([
      testData.createProject(),
      testData.createStewardOrganization(),
    ]);
    const askerCaller = await callerFor(steward.admin);
    await askerCaller.projects.addStewards({
      projectId: project.id,
      stewardProfileIds: [asked.profileId],
    });
    const askedCaller = await callerFor(asked.admin);

    const result = await askedCaller.projects.listStewardshipAsks({});

    expect(result).toEqual({
      items: [
        {
          id: expect.any(String),
          project: { id: project.id, name: project.name, slug: project.slug },
          stewardProfile: expect.objectContaining({ id: asked.profileId }),
          askedByProfile: expect.objectContaining({
            id: await getCurrentProfileId(steward.admin.id),
          }),
          askedAt: expect.any(String),
        },
      ],
      next: null,
    });
    expect(await askerCaller.projects.listStewardshipAsks({})).toEqual({
      items: [],
      next: null,
    });

    await askedCaller.projects.acceptStewardships({
      projectId: project.id,
      stewardProfileIds: [asked.profileId],
    });

    expect(await askedCaller.projects.listStewardshipAsks({})).toEqual({
      items: [],
      next: null,
    });
  });

  it('drops a declined ask', async ({ task, onTestFinished }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project } = await testData.createProject();
    const asked = await testData.addPendingSteward({ project });
    const caller = await callerFor(asked.admin);

    expect((await caller.projects.listStewardshipAsks({})).items).toHaveLength(
      1,
    );

    await caller.projects.removeStewards({
      projectId: project.id,
      stewardProfileIds: [asked.profileId],
    });

    expect((await caller.projects.listStewardshipAsks({})).items).toEqual([]);
  });

  it('pages the asks newest first', async ({ task, onTestFinished }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const asked = await testData.createStewardOrganization();
    const { project: older } = await testData.createProject({
      data: { name: `Older ${task.id}` },
    });
    await testData.addPendingSteward({ project: older, steward: asked });
    const { project: newer } = await testData.createProject({
      data: { name: `Newer ${task.id}` },
    });
    await testData.addPendingSteward({ project: newer, steward: asked });
    const caller = await callerFor(asked.admin);

    const first = await caller.projects.listStewardshipAsks({ limit: 1 });
    expect(first.items.map(({ project }) => project.id)).toEqual([newer.id]);
    expect(first.next).toEqual(expect.any(String));

    const second = await caller.projects.listStewardshipAsks({
      limit: 1,
      cursor: first.next,
    });
    expect(second).toEqual({
      items: [
        expect.objectContaining({
          project: expect.objectContaining({ id: older.id }),
        }),
      ],
      next: null,
    });
  });
});
