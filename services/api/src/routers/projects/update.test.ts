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

describeAccessTierGating('projects.update', {
  noJwt: accessTierGatingCell(
    'rejects no-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.noJwt();
      await expectFailsAccessTierGate(
        caller.projects.update({ projectId: randomUUID(), name: 'x' }),
        'none',
      );
    },
  ),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(
        caller.projects.update({ projectId: randomUUID(), name: 'x' }),
        'anon',
      );
    },
  ),

  userJwt: accessTierGatingCell(
    'rejects user-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectFailsAccessTierGate(
        caller.projects.update({ projectId: randomUUID(), name: 'x' }),
        'user',
      );
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT caller past the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(
        caller.projects.update({ projectId: randomUUID(), name: 'x' }),
      );
    },
  ),
});

describe.concurrent('projects.update', () => {
  it('returns the updated project', async ({ task, onTestFinished }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const {
      project,
      steward: { admin: creator },
    } = await testData.createProject();
    const caller = await createAuthenticatedCaller(creator.email ?? '');

    const updated = await caller.projects.update({
      projectId: project.id,
      name: 'Updated',
      website: 'https://example.org/updated',
      location: { lat: 3, lng: 4 },
    });

    expect(updated).toEqual({
      ...project,
      name: 'Updated',
      website: 'https://example.org/updated',
      location: {
        placeId: `project-location:${project.profileId}`,
        address: null,
        lat: 3,
        lng: 4,
      },
      updatedAt: expect.any(String),
    });
  });

  it('refuses a fallback place id of another profile', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const {
      project,
      steward: { admin: creator },
    } = await testData.createProject();
    const caller = await createAuthenticatedCaller(creator.email ?? '');

    await expect(
      caller.projects.update({
        projectId: project.id,
        location: {
          lat: 1,
          lng: 2,
          placeId: `project-location:${randomUUID()}`,
        },
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('answers 403 to a Member of the steward organization and to a non-member', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [{ project, steward }, outsider] = await Promise.all([
      testData.createProject(),
      testData.createUser(),
    ]);

    for (const user of [steward.member, outsider]) {
      const caller = await createAuthenticatedCaller(user.email ?? '');

      await expect(
        caller.projects.update({ projectId: project.id, name: 'Taken over' }),
      ).rejects.toMatchObject({ cause: { statusCode: 403 } });
    }
  });
});
