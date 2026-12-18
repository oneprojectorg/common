import {
  TestProfileUserDataManager,
  TestProjectsDataManager,
} from '@op/common/testing';
import { mockCapture } from '@op/common/testing/mocks/posthog';
import { EntityType } from '@op/db/schema';
import { describe, expect, it, vi } from 'vitest';

import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../test/helpers/gating';
import { createAuthenticatedCaller } from '../../test/supabase-utils';

describeAccessTierGating('profile.addRelationship', {
  noJwt: accessTierGatingCell('rejects no-JWT caller', async ({ callers }) => {
    const caller = await callers.noJwt();
    await expectFailsAccessTierGate(
      caller.profile.addRelationship({
        targetProfileId: '00000000-0000-0000-0000-000000000000',
        relationshipType: 'following',
      }),
      'none',
    );
  }),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(
        caller.profile.addRelationship({
          targetProfileId: '00000000-0000-0000-0000-000000000000',
          relationshipType: 'following',
        }),
        'anon',
      );
    },
  ),

  userJwt: accessTierGatingCell(
    'rejects user-JWT caller',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectFailsAccessTierGate(
        caller.profile.addRelationship({
          targetProfileId: '00000000-0000-0000-0000-000000000000',
          relationshipType: 'following',
        }),
        'user',
      );
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT caller',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(
        caller.profile.addRelationship({
          targetProfileId: '00000000-0000-0000-0000-000000000000',
          relationshipType: 'following',
        }),
      );
    },
  ),
});

describeAccessTierGating('profile.removeRelationship', {
  noJwt: accessTierGatingCell('rejects no-JWT caller', async ({ callers }) => {
    const caller = await callers.noJwt();
    await expectFailsAccessTierGate(
      caller.profile.removeRelationship({
        targetProfileId: '00000000-0000-0000-0000-000000000000',
        relationshipType: 'following',
      }),
      'none',
    );
  }),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(
        caller.profile.removeRelationship({
          targetProfileId: '00000000-0000-0000-0000-000000000000',
          relationshipType: 'following',
        }),
        'anon',
      );
    },
  ),

  userJwt: accessTierGatingCell(
    'rejects user-JWT caller',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectFailsAccessTierGate(
        caller.profile.removeRelationship({
          targetProfileId: '00000000-0000-0000-0000-000000000000',
          relationshipType: 'following',
        }),
        'user',
      );
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT caller',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(
        caller.profile.removeRelationship({
          targetProfileId: '00000000-0000-0000-0000-000000000000',
          relationshipType: 'following',
        }),
      );
    },
  ),
});

describeAccessTierGating('profile.getRelationships', {
  noJwt: accessTierGatingCell(
    'admits no-JWT past the tier gate',
    async ({ callers }) => {
      const caller = await callers.noJwt();
      await expectPassesAccessTierGate(
        caller.profile.getRelationships({ types: ['following'] }),
      );
    },
  ),

  anonJwt: accessTierGatingCell(
    'admits anon-JWT past the tier gate',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectPassesAccessTierGate(
        caller.profile.getRelationships({ types: ['following'] }),
      );
    },
  ),

  userJwt: accessTierGatingCell(
    'admits out-of-network user-JWT past the tier gate',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectPassesAccessTierGate(
        caller.profile.getRelationships({ types: ['following'] }),
      );
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT caller',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(
        caller.profile.getRelationships({ types: ['following'] }),
      );
    },
  ),
});

describe.concurrent('project follow analytics', () => {
  it('sends project_followed and project_unfollowed for a project', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [creator, follower] = await Promise.all([
      testData.createUser(),
      testData.createUser(),
    ]);
    const project = await testData.createProject({ user: creator });
    const caller = await createAuthenticatedCaller(follower.email ?? '');
    const target = {
      targetProfileId: project.profileId,
      relationshipType: 'following',
    } as const;

    await caller.profile.addRelationship(target);
    await vi.waitFor(() =>
      expect(mockCapture).toHaveBeenCalledWith({
        distinctId: follower.id,
        event: 'project_followed',
        properties: { project_id: project.id, profile_id: project.profileId },
      }),
    );

    await caller.profile.removeRelationship(target);
    await vi.waitFor(() =>
      expect(mockCapture).toHaveBeenCalledWith({
        distinctId: follower.id,
        event: 'project_unfollowed',
        properties: { project_id: project.id, profile_id: project.profileId },
      }),
    );
  });

  it('sends no project event for an organization', async ({
    task,
    onTestFinished,
  }) => {
    const projects = new TestProjectsDataManager(task.id, onTestFinished);
    const profiles = new TestProfileUserDataManager(task.id, onTestFinished);
    const [follower, { profile: organization }] = await Promise.all([
      projects.createUser(),
      profiles.createProfile({ type: EntityType.ORG }),
    ]);
    const caller = await createAuthenticatedCaller(follower.email ?? '');

    await caller.profile.addRelationship({
      targetProfileId: organization.id,
      relationshipType: 'following',
    });
    await caller.profile.removeRelationship({
      targetProfileId: organization.id,
      relationshipType: 'following',
    });

    const projectEvents = mockCapture.mock.calls.filter(
      ([event]) =>
        event?.distinctId === follower.id &&
        ['project_followed', 'project_unfollowed'].includes(event?.event),
    );
    expect(projectEvents).toEqual([]);
  });
});
