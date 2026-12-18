import { TestProjectsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../test/helpers/gating';
import { createAuthenticatedCaller } from '../../test/supabase-utils';

describeAccessTierGating('projects.create', {
  noJwt: accessTierGatingCell(
    'rejects no-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.noJwt();
      await expectFailsAccessTierGate(
        caller.projects.create({ name: 'Gated' }),
        'none',
      );
    },
  ),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(
        caller.projects.create({ name: 'Gated' }),
        'anon',
      );
    },
  ),

  userJwt: accessTierGatingCell(
    'rejects user-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectFailsAccessTierGate(
        caller.projects.create({ name: 'Gated' }),
        'user',
      );
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT caller past the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(caller.projects.create({ name: ' ' }));
    },
  ),
});

describe.concurrent('projects.create', () => {
  it('creates a project and returns it with its location', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const creator = await testData.createUser();
    const caller = await createAuthenticatedCaller(creator.email ?? '');

    const project = await caller.projects.create({
      name: '  Bike Lanes  ',
      description: 'Paint lanes.',
      website: 'https://example.org/bikes',
      location: { lat: 1.5, lng: 2.5, address: 'Downtown' },
    });
    testData.trackProject(project);

    expect(project).toMatchObject({
      name: 'Bike Lanes',
      description: 'Paint lanes.',
      website: 'https://example.org/bikes',
      processInstanceId: null,
      location: { address: 'Downtown', lat: 1.5, lng: 2.5 },
    });
  });

  it('rejects a blank name and a website that is not a public URL', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const creator = await testData.createUser();
    const caller = await createAuthenticatedCaller(creator.email ?? '');

    await expect(caller.projects.create({ name: '   ' })).rejects.toMatchObject(
      { code: 'BAD_REQUEST' },
    );
    await expect(
      caller.projects.create({ name: 'Valid', website: 'not a url' }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      caller.projects.create({ name: 'Valid', website: 'http://localhost' }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('ignores a process instance id that the client sends', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const creator = await testData.createUser();
    const caller = await createAuthenticatedCaller(creator.email ?? '');
    const input = { name: 'No process', processInstanceId: randomUUID() };

    const project = await caller.projects.create(input);
    testData.trackProject(project);

    const stored = await db.query.projects.findFirst({
      where: { id: project.id },
      columns: { processInstanceId: true },
    });
    expect(project.processInstanceId).toBeNull();
    expect(stored?.processInstanceId).toBeNull();
  });

  it('rejects a place id that names the fallback row of another profile', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const creator = await testData.createUser();
    const caller = await createAuthenticatedCaller(creator.email ?? '');
    const pin = { lat: 1, lng: 2 };

    for (const placeId of [
      `project-location:${randomUUID()}`,
      `proposal-location:${randomUUID()}`,
      'p'.repeat(513),
    ]) {
      await expect(
        caller.projects.create({
          name: 'Bad place',
          location: { ...pin, placeId },
        }),
      ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    }

    // 512 characters is the column length, and still a valid place id.
    const placeId = 'p'.repeat(512);
    testData.trackPlaceId(placeId);
    const project = await caller.projects.create({
      name: 'Long place',
      location: { ...pin, placeId },
    });
    testData.trackProject(project);
    expect(project.location?.placeId).toBe(placeId);
  });
});
