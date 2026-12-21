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

  it('returns every steward with its acceptance, accepted first', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const pending = await testData.addPendingSteward({ project });
    const accepted = await testData.addSteward({ project });
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');

    const { stewards } = await caller.projects.get({ slug: project.slug });

    expect(stewards).toEqual([
      expect.objectContaining({
        id: steward.profileId,
        acceptedAt: expect.any(String),
      }),
      expect.objectContaining({
        id: accepted.profileId,
        acceptedAt: expect.any(String),
      }),
      expect.objectContaining({ id: pending.profileId, acceptedAt: null }),
    ]);
  });

  it('counts the top-level updates, not the replies or the reason of an archive', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const { project: otherProject } = await testData.createProject({
      steward,
    });
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');

    const before = await caller.projects.get({ slug: project.slug });
    const first = await caller.posts.createPost({
      content: 'Planning.',
      profileId: project.profileId,
    });
    await caller.posts.createPost({
      content: 'Work started.',
      profileId: project.profileId,
    });
    await caller.posts.createPost({
      content: 'A reply.',
      parentPostId: first.id,
    });
    await caller.posts.createPost({
      content: 'Elsewhere.',
      profileId: otherProject.profileId,
    });
    const after = await caller.projects.get({ slug: project.slug });
    const archiveReason = await caller.posts.createPost({
      content: 'The site closed.',
      profileId: project.profileId,
    });
    await caller.projects.setStatus({
      projectId: project.id,
      status: 'archived',
      postId: archiveReason.id,
    });
    const archived = await caller.projects.get({ slug: project.slug });

    expect(before.updateCount).toBe(0);
    expect(after.updateCount).toBe(2);
    expect(archived.updateCount).toBe(2);
  });

  it('names the stewards linked at creation as its creators', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    await testData.addSteward({ project });
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');

    const { creators } = await caller.projects.get({ slug: project.slug });

    expect(creators).toEqual([
      expect.objectContaining({ id: steward.profileId, type: 'org' }),
    ]);
  });
});
