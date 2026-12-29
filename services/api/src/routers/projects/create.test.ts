import { getCurrentProfileId } from '@op/common';
import { TestProjectsDataManager } from '@op/common/testing';
import { mockCapture } from '@op/common/testing/mocks/posthog';
import { db } from '@op/db/client';
import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../test/helpers/gating';
import { createAuthenticatedCaller } from '../../test/supabase-utils';

const GATED_INPUT = { stewardProfileIds: [randomUUID()] };

describeAccessTierGating('projects.create', {
  noJwt: accessTierGatingCell(
    'rejects no-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.noJwt();
      await expectFailsAccessTierGate(
        caller.projects.create({ ...GATED_INPUT, name: 'Gated' }),
        'none',
      );
    },
  ),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(
        caller.projects.create({ ...GATED_INPUT, name: 'Gated' }),
        'anon',
      );
    },
  ),

  userJwt: accessTierGatingCell(
    'rejects user-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectFailsAccessTierGate(
        caller.projects.create({ ...GATED_INPUT, name: 'Gated' }),
        'user',
      );
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT caller past the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(
        caller.projects.create({ ...GATED_INPUT, name: ' ' }),
      );
    },
  ),
});

describe.concurrent('projects.create', () => {
  it('creates a project and returns it with its location', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const steward = await testData.createStewardOrganization();
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');

    const project = await caller.projects.create({
      stewardProfileIds: [steward.profileId],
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
      stewards: [{ id: steward.profileId, type: 'org' }],
    });
    const actorProfileId = await getCurrentProfileId(steward.admin.id);
    const row = await db.query.projects.findFirst({
      where: { id: project.id },
      columns: { createdByProfileId: true },
      with: {
        stewards: {
          columns: { createdByProfileId: true, acceptedByProfileId: true },
        },
      },
    });
    expect(row).toEqual({
      createdByProfileId: actorProfileId,
      stewards: [
        {
          createdByProfileId: actorProfileId,
          acceptedByProfileId: actorProfileId,
        },
      ],
    });
    await vi.waitFor(() =>
      expect(mockCapture).toHaveBeenCalledWith({
        distinctId: steward.admin.id,
        event: 'project_created',
        properties: expect.objectContaining({
          project_id: project.id,
          steward_profile_ids: [steward.profileId],
        }),
      }),
    );
  });

  it('answers 403 to a Member of the steward organization and 404 to a steward that is not an organization', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const steward = await testData.createStewardOrganization();
    const memberCaller = await createAuthenticatedCaller(
      steward.member.email ?? '',
    );

    await expect(
      memberCaller.projects.create({
        stewardProfileIds: [steward.profileId],
        name: 'By a member',
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 403 } });
    await expect(
      memberCaller.projects.create({
        stewardProfileIds: [randomUUID()],
        name: 'No steward',
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 404 } });
  });

  it('rejects a blank name, an empty steward list and a website that is not a public URL', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const steward = await testData.createStewardOrganization();
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');

    await expect(
      caller.projects.create({
        stewardProfileIds: [steward.profileId],
        name: '   ',
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      caller.projects.create({ stewardProfileIds: [], name: 'No steward' }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      caller.projects.create({
        stewardProfileIds: [steward.profileId],
        name: 'Valid',
        website: 'not a url',
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      caller.projects.create({
        stewardProfileIds: [steward.profileId],
        name: 'Valid',
        website: 'http://localhost',
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('ignores a process instance id that the client sends', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const steward = await testData.createStewardOrganization();
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');
    const input = {
      stewardProfileIds: [steward.profileId],
      name: 'No process',
      processInstanceId: randomUUID(),
    };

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
    const steward = await testData.createStewardOrganization();
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');
    const pin = { lat: 1, lng: 2 };

    for (const placeId of [
      `project-location:${randomUUID()}`,
      `proposal-location:${randomUUID()}`,
      'p'.repeat(513),
    ]) {
      await expect(
        caller.projects.create({
          stewardProfileIds: [steward.profileId],
          name: 'Bad place',
          location: { ...pin, placeId },
        }),
      ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    }

    // 512 characters is the column length, and still a valid place id.
    const placeId = 'p'.repeat(512);
    testData.trackPlaceId(placeId);
    const project = await caller.projects.create({
      stewardProfileIds: [steward.profileId],
      name: 'Long place',
      location: { ...pin, placeId },
    });
    testData.trackProject(project);
    expect(project.location?.placeId).toBe(placeId);
  });
});
