import {
  TestProjectsDataManager,
  defaultProjectStatus,
} from '@op/common/testing';
import { db, eq } from '@op/db/client';
import { ProfileRelationshipType, posts, projects } from '@op/db/schema';
import { describe, expect, it } from 'vitest';

import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../test/helpers/gating';
import { createAuthenticatedCaller } from '../../test/supabase-utils';

describeAccessTierGating('projects.list', {
  noJwt: accessTierGatingCell(
    'rejects no-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.noJwt();
      await expectFailsAccessTierGate(caller.projects.list({}), 'none');
    },
  ),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(caller.projects.list({}), 'anon');
    },
  ),

  userJwt: accessTierGatingCell(
    'rejects user-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectFailsAccessTierGate(caller.projects.list({}), 'user');
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT caller past the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(caller.projects.list({}));
    },
  ),
});

// Later than any project another test makes, so these two lead the list.
const NEWER = '2998-01-01 00:00:00.000002+00';
const OLDER = '2998-01-01 00:00:00.000001+00';

describe('projects.list', () => {
  it('pages through the projects with the cursor it returns', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project: older, steward } = await testData.createProject();
    const { project: newer } = await testData.createProject({ steward });
    await Promise.all([
      db
        .update(projects)
        .set({ createdAt: OLDER })
        .where(eq(projects.id, older.id)),
      db
        .update(projects)
        .set({ createdAt: NEWER })
        .where(eq(projects.id, newer.id)),
    ]);
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');

    const firstPage = await caller.projects.list({ limit: 1 });
    expect(firstPage.items).toEqual([
      {
        ...newer,
        // Pinning `createdAt` above also moves `updatedAt`.
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
        lastUpdatedAt: null,
      },
    ]);
    expect(firstPage.next).toEqual(expect.any(String));

    const secondPage = await caller.projects.list({
      cursor: firstPage.next,
      limit: 1,
    });
    expect(secondPage.items.map((project) => project.id)).toEqual([older.id]);
  });

  it('filters by steward and by the caller organizations, and returns each project with its stewards', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const outsider = await testData.createUser();
    const [memberCaller, outsiderCaller] = await Promise.all([
      createAuthenticatedCaller(steward.member.email ?? ''),
      createAuthenticatedCaller(outsider.email ?? ''),
    ]);

    const [bySteward, byCallerOrganizations, forOutsider] = await Promise.all([
      outsiderCaller.projects.list({ stewardProfileId: steward.profileId }),
      memberCaller.projects.list({ stewardedByCallerOrganizations: true }),
      outsiderCaller.projects.list({ stewardedByCallerOrganizations: true }),
    ]);

    const listedProject = { ...project, lastUpdatedAt: null };
    expect(bySteward.items).toEqual([listedProject]);
    expect(byCallerOrganizations.items).toEqual([listedProject]);
    expect(byCallerOrganizations.items[0]?.stewards).toEqual([
      expect.objectContaining({ id: steward.profileId }),
    ]);
    expect(forOutsider).toEqual({ items: [], next: null });
  });

  it('returns the accepted stewards of each project only', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    await testData.addPendingSteward({ project });
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');

    const { items } = await caller.projects.list({
      stewardProfileId: steward.profileId,
    });

    expect(items.map(({ stewards }) => stewards.map(({ id }) => id))).toEqual([
      [steward.profileId],
    ]);
  });

  it('ignores a removed steward in the steward filters and the listed stewards', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const removed = await testData.addSteward({ project });
    const stewardCaller = await createAuthenticatedCaller(
      steward.admin.email ?? '',
    );
    await stewardCaller.projects.removeStewards({
      projectId: project.id,
      stewardProfileIds: [removed.profileId],
    });
    const removedCaller = await createAuthenticatedCaller(
      removed.member.email ?? '',
    );

    const [byRemoved, byRemovedCallerOrganizations, bySteward] =
      await Promise.all([
        removedCaller.projects.list({ stewardProfileId: removed.profileId }),
        removedCaller.projects.list({ stewardedByCallerOrganizations: true }),
        stewardCaller.projects.list({ stewardProfileId: steward.profileId }),
      ]);

    expect(byRemoved).toEqual({ items: [], next: null });
    expect(byRemovedCallerOrganizations).toEqual({ items: [], next: null });
    expect(
      bySteward.items.map(({ stewards }) => stewards.map(({ id }) => id)),
    ).toEqual([[steward.profileId]]);
  });

  it('filters by one or several statuses, counts a project with no status row as not started, and pages under the filter', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project: oldest, steward } = await testData.createProject();
    const { project: middle } = await testData.createProject({ steward });
    const { project: newest } = await testData.createProject({ steward });
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');
    await Promise.all([
      caller.projects.setStatus({
        projectId: oldest.id,
        status: 'in_progress',
      }),
      caller.projects.setStatus({ projectId: middle.id, status: 'complete' }),
    ]);
    const listIds = async (statuses: string[]) => {
      const { items } = await caller.projects.list({
        stewardProfileId: steward.profileId,
        statuses,
      });
      return items.map(({ id }) => id);
    };

    expect(await listIds(['complete'])).toEqual([middle.id]);
    expect(await listIds(['not_started'])).toEqual([newest.id]);
    expect(await listIds(['not_started', 'in_progress'])).toEqual([
      newest.id,
      oldest.id,
    ]);
    expect(await listIds(['dropped'])).toEqual([]);

    const firstPage = await caller.projects.list({
      stewardProfileId: steward.profileId,
      statuses: ['not_started', 'in_progress'],
      limit: 1,
    });
    const secondPage = await caller.projects.list({
      stewardProfileId: steward.profileId,
      statuses: ['not_started', 'in_progress'],
      limit: 1,
      cursor: firstPage.next,
    });

    expect(firstPage.items.map(({ id }) => id)).toEqual([newest.id]);
    expect(secondPage).toEqual({
      items: [
        expect.objectContaining({
          id: oldest.id,
          status: defaultProjectStatus('in_progress'),
        }),
      ],
      next: null,
    });
  });

  it('matches no project for a phase id that no list has', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { steward } = await testData.createProject();
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');

    await expect(
      caller.projects.list({
        stewardProfileId: steward.profileId,
        statuses: ['on_hold'],
      }),
    ).resolves.toEqual({ items: [], next: null });
  });

  it('filters by the projects the caller follows, ignores pending follows and the follows of others, and combines with statuses across pages', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project: older, steward } = await testData.createProject();
    const { project: newer } = await testData.createProject({ steward });
    const { project: pending } = await testData.createProject({ steward });
    const { project: othersOnly } = await testData.createProject({ steward });
    const [follower, other] = await Promise.all([
      testData.createUser(),
      testData.createUser(),
    ]);
    const [followerCaller, otherCaller, stewardCaller] = await Promise.all([
      createAuthenticatedCaller(follower.email ?? ''),
      createAuthenticatedCaller(other.email ?? ''),
      createAuthenticatedCaller(steward.admin.email ?? ''),
    ]);
    const follow = ({
      profileId,
      pending: isPending = false,
    }: {
      profileId: string;
      pending?: boolean;
    }) => ({
      targetProfileId: profileId,
      relationshipType: ProfileRelationshipType.FOLLOWING,
      pending: isPending,
    });
    await Promise.all([
      followerCaller.profile.addRelationship(follow(older)),
      followerCaller.profile.addRelationship(follow(newer)),
      followerCaller.profile.addRelationship({
        ...follow(pending),
        pending: true,
      }),
      otherCaller.profile.addRelationship(follow(othersOnly)),
      stewardCaller.projects.setStatus({
        projectId: newer.id,
        status: 'in_progress',
      }),
    ]);
    const listIds = async (input: { statuses?: string[] } = {}) => {
      const { items } = await followerCaller.projects.list({
        followedByCaller: true,
        ...input,
      });
      return items.map(({ id }) => id);
    };

    expect(await listIds()).toEqual([newer.id, older.id]);
    expect(await listIds({ statuses: ['not_started'] })).toEqual([older.id]);

    const firstPage = await followerCaller.projects.list({
      followedByCaller: true,
      limit: 1,
    });
    const secondPage = await followerCaller.projects.list({
      followedByCaller: true,
      limit: 1,
      cursor: firstPage.next,
    });

    expect(firstPage.items.map(({ id }) => id)).toEqual([newer.id]);
    expect(secondPage).toEqual({
      items: [expect.objectContaining({ id: older.id })],
      next: null,
    });
  });

  it('dates each project by its newest top-level post, ignores replies and deleted posts, and gives null with none', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project: updated, steward } = await testData.createProject();
    const { project: deletedOnly } = await testData.createProject({
      steward,
    });
    const { project: none } = await testData.createProject({ steward });
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');

    await caller.posts.createPost({
      content: 'First.',
      profileId: updated.profileId,
    });
    const newest = await caller.posts.createPost({
      content: 'Second.',
      profileId: updated.profileId,
    });
    await caller.posts.createPost({
      content: 'A reply.',
      parentPostId: newest.id,
    });
    const removed = await caller.posts.createPost({
      content: 'Gone.',
      profileId: deletedOnly.profileId,
    });
    await db.delete(posts).where(eq(posts.id, removed.id));
    const [newestRow] = await db
      .select({ createdAt: posts.createdAt })
      .from(posts)
      .where(eq(posts.id, newest.id));

    const { items } = await caller.projects.list({
      stewardProfileId: steward.profileId,
    });
    const lastUpdatedById = new Map(
      items.map(({ id, lastUpdatedAt }) => [id, lastUpdatedAt]),
    );

    expect(new Date(lastUpdatedById.get(updated.id) ?? '').getTime()).toEqual(
      new Date(newestRow?.createdAt ?? '').getTime(),
    );
    expect(lastUpdatedById.get(deletedOnly.id)).toBeNull();
    expect(lastUpdatedById.get(none.id)).toBeNull();
  });
});
