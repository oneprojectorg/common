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

describeAccessTierGating('projects.addStewards', {
  noJwt: accessTierGatingCell(
    'rejects no-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.noJwt();
      await expectFailsAccessTierGate(
        caller.projects.addStewards(input()),
        'none',
      );
    },
  ),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(
        caller.projects.addStewards(input()),
        'anon',
      );
    },
  ),

  userJwt: accessTierGatingCell(
    'rejects user-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectFailsAccessTierGate(
        caller.projects.addStewards(input()),
        'user',
      );
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT caller past the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(caller.projects.addStewards(input()));
    },
  ),
});

describe.concurrent('projects.addStewards', () => {
  it('accepts an organization the caller administers at once, and asks any other organization', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [{ project, steward }, own, other] = await Promise.all([
      testData.createProject(),
      testData.createStewardOrganization(),
      testData.createStewardOrganization(),
    ]);
    await testData.addOrganizationMember({
      user: steward.admin,
      organizationId: own.organizationId,
      role: 'Admin',
    });
    const caller = await callerFor(steward.admin);

    const result = await caller.projects.addStewards({
      projectId: project.id,
      stewardProfileIds: [own.profileId, other.profileId],
    });

    expect(result.id).toBe(project.id);
    expect(
      result.stewards.map(({ id, acceptedAt }) => ({
        id,
        isAccepted: acceptedAt !== null,
      })),
    ).toEqual([
      { id: steward.profileId, isAccepted: true },
      { id: own.profileId, isAccepted: true },
      { id: other.profileId, isAccepted: false },
    ]);

    const actorProfileId = await getCurrentProfileId(steward.admin.id);
    const links = await db.query.profileStewards.findMany({
      where: {
        profileId: project.profileId,
        stewardProfileId: { in: [own.profileId, other.profileId] },
      },
      columns: {
        stewardProfileId: true,
        createdByProfileId: true,
        acceptedByProfileId: true,
      },
    });
    expect(links).toEqual(
      expect.arrayContaining([
        {
          stewardProfileId: own.profileId,
          createdByProfileId: actorProfileId,
          acceptedByProfileId: actorProfileId,
        },
        {
          stewardProfileId: other.profileId,
          createdByProfileId: actorProfileId,
          acceptedByProfileId: null,
        },
      ]),
    );

    // The ask gives the other organization nothing yet.
    const otherAdminCaller = await callerFor(other.admin);
    await expect(
      otherAdminCaller.projects.update({ projectId: project.id, name: 'x' }),
    ).rejects.toMatchObject({ cause: { statusCode: 403 } });
  });

  it('leaves a link that exists as it is', async ({ task, onTestFinished }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const pending = await testData.addPendingSteward({ project });
    const caller = await callerFor(steward.admin);

    const result = await caller.projects.addStewards({
      projectId: project.id,
      stewardProfileIds: [steward.profileId, pending.profileId],
    });

    expect(
      result.stewards.map(({ id, acceptedAt }) => ({
        id,
        isAccepted: acceptedAt !== null,
      })),
    ).toEqual([
      { id: steward.profileId, isAccepted: true },
      { id: pending.profileId, isAccepted: false },
    ]);
  });

  it('refuses a Member of the steward organization and a pending steward', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [{ project, steward }, other] = await Promise.all([
      testData.createProject(),
      testData.createStewardOrganization(),
    ]);
    const pending = await testData.addPendingSteward({ project });

    for (const user of [steward.member, pending.admin]) {
      const caller = await callerFor(user);
      await expect(
        caller.projects.addStewards({
          projectId: project.id,
          stewardProfileIds: [other.profileId],
        }),
      ).rejects.toMatchObject({ cause: { statusCode: 403 } });
    }
  });

  it('refuses a profile that is not an organization', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [{ project, steward }, second] = await Promise.all([
      testData.createProject(),
      testData.createProject(),
    ]);
    const caller = await callerFor(steward.admin);

    await expect(
      caller.projects.addStewards({
        projectId: project.id,
        stewardProfileIds: [second.project.profileId],
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 404 } });
  });

  it('refuses more than the maximum number of stewards, and writes none', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [{ project, steward }, ...organizations] = await Promise.all([
      testData.createProject(),
      ...Array.from({ length: 10 }, () => testData.createStewardOrganization()),
    ]);
    const organizationProfileIds = organizations.map(
      ({ profileId }) => profileId,
    );
    const caller = await callerFor(steward.admin);

    await expect(
      caller.projects.addStewards({
        projectId: project.id,
        stewardProfileIds: organizationProfileIds,
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 400 } });
    expect(
      await db.query.profileStewards.findMany({
        where: { profileId: project.profileId },
      }),
    ).toHaveLength(1);

    const result = await caller.projects.addStewards({
      projectId: project.id,
      stewardProfileIds: organizationProfileIds.slice(1),
    });
    expect(result.stewards).toHaveLength(10);
  });
});
