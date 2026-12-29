import {
  TestProjectsDataManager,
  defaultProjectStatus,
} from '@op/common/testing';
import { mockCapture } from '@op/common/testing/mocks/posthog';
import { db, eq } from '@op/db/client';
import { posts, profileStatusUpdates } from '@op/db/schema';
import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../test/helpers/gating';
import { createAuthenticatedCaller } from '../../test/supabase-utils';

const input = () => ({ projectId: randomUUID(), status: 'in_progress' });

describeAccessTierGating('projects.setStatus', {
  noJwt: accessTierGatingCell(
    'rejects no-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.noJwt();
      await expectFailsAccessTierGate(
        caller.projects.setStatus(input()),
        'none',
      );
    },
  ),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(
        caller.projects.setStatus(input()),
        'anon',
      );
    },
  ),

  userJwt: accessTierGatingCell(
    'rejects user-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectFailsAccessTierGate(
        caller.projects.setStatus(input()),
        'user',
      );
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT caller past the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(caller.projects.setStatus(input()));
    },
  ),
});

const statusRowsOf = (profileId: string) =>
  db
    .select({
      status: profileStatusUpdates.status,
      postId: profileStatusUpdates.postId,
      createdByProfileId: profileStatusUpdates.createdByProfileId,
    })
    .from(profileStatusUpdates)
    .where(eq(profileStatusUpdates.profileId, profileId));

describe.concurrent('projects.setStatus', () => {
  it('gives a new project the default status', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');

    const [fetched, { items }] = await Promise.all([
      caller.projects.get({ slug: project.slug }),
      caller.projects.list({ stewardProfileId: steward.profileId }),
    ]);

    expect(fetched).toMatchObject({
      status: defaultProjectStatus('not_started'),
      statusUpdatedAt: null,
      phase: defaultProjectStatus('not_started'),
      previousPhase: null,
      archive: null,
      statusReason: null,
    });
    expect(items).toEqual([
      expect.objectContaining({
        status: defaultProjectStatus('not_started'),
        statusUpdatedAt: null,
      }),
    ]);
  });

  it('lets an Admin of a steward organization set the status with an update, and records who set it', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');
    const update = await caller.posts.createPost({
      content: 'Work started.',
      profileId: project.profileId,
    });

    const result = await caller.projects.setStatus({
      projectId: project.id,
      status: 'in_progress',
      postId: update.id,
    });

    expect(result).toEqual({
      id: project.id,
      status: defaultProjectStatus('in_progress'),
      onHold: false,
      statusUpdatedAt: expect.any(String),
    });
    expect(await statusRowsOf(project.profileId)).toEqual([
      {
        status: 'in_progress',
        postId: update.id,
        createdByProfileId: update.profileId,
      },
    ]);
    expect(await caller.projects.get({ slug: project.slug })).toMatchObject({
      status: defaultProjectStatus('in_progress'),
      statusUpdatedAt: result.statusUpdatedAt,
    });
  });

  it('refuses a Member of the steward organization and an Admin of another organization', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [{ project, steward }, other] = await Promise.all([
      testData.createProject(),
      testData.createStewardOrganization(),
    ]);
    const [memberCaller, otherCaller] = await Promise.all([
      createAuthenticatedCaller(steward.member.email ?? ''),
      createAuthenticatedCaller(other.admin.email ?? ''),
    ]);

    await expect(
      memberCaller.projects.setStatus({
        projectId: project.id,
        status: 'complete',
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 403 } });
    await expect(
      otherCaller.projects.setStatus({
        projectId: project.id,
        status: 'complete',
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 403 } });
    expect(await statusRowsOf(project.profileId)).toEqual([]);
  });

  it('refuses a status that is not a project status', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');

    await expect(
      caller.projects.setStatus({ projectId: project.id, status: 'on_hold' }),
    ).rejects.toMatchObject({ cause: { statusCode: 400 } });
    expect(await statusRowsOf(project.profileId)).toEqual([]);
  });

  it('refuses an update of another project and a reply', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const { project: otherProject } = await testData.createProject({
      steward,
    });
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');
    const [update, otherUpdate] = await Promise.all([
      caller.posts.createPost({
        content: 'An update.',
        profileId: project.profileId,
      }),
      caller.posts.createPost({
        content: 'An update on the other project.',
        profileId: otherProject.profileId,
      }),
    ]);
    const reply = await caller.posts.createPost({
      content: 'A reply.',
      parentPostId: update.id,
    });

    await expect(
      caller.projects.setStatus({
        projectId: project.id,
        status: 'in_progress',
        postId: otherUpdate.id,
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 400 } });
    await expect(
      caller.projects.setStatus({
        projectId: project.id,
        status: 'in_progress',
        postId: reply.id,
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 400 } });
    expect(await statusRowsOf(project.profileId)).toEqual([]);
  });

  it('writes nothing when the project already has the status', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');

    const unchanged = await caller.projects.setStatus({
      projectId: project.id,
      status: 'not_started',
    });
    const first = await caller.projects.setStatus({
      projectId: project.id,
      status: 'in_progress',
    });
    const second = await caller.projects.setStatus({
      projectId: project.id,
      status: 'in_progress',
    });

    expect(unchanged).toEqual({
      id: project.id,
      status: defaultProjectStatus('not_started'),
      onHold: false,
      statusUpdatedAt: null,
    });
    expect(second).toEqual(first);
    expect(await statusRowsOf(project.profileId)).toHaveLength(1);
  });

  it('reads the latest row as the status, the row before it as the previous phase, and dates each phase reached', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');

    const started = await caller.projects.setStatus({
      projectId: project.id,
      status: 'in_progress',
    });
    const complete = await caller.projects.setStatus({
      projectId: project.id,
      status: 'complete',
    });

    expect(await caller.projects.get({ slug: project.slug })).toMatchObject({
      status: defaultProjectStatus('complete'),
      statusUpdatedAt: complete.statusUpdatedAt,
      phase: defaultProjectStatus('complete'),
      previousPhase: defaultProjectStatus('in_progress'),
      phaseReachedDates: {
        in_progress: started.statusUpdatedAt,
        complete: complete.statusUpdatedAt,
      },
    });
  });

  it('drops a project with the update that says why, keeps the phase it was dropped in, and takes it back up on a move to a phase', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');
    const postUpdate = (content: string) =>
      caller.posts.createPost({ content, profileId: project.profileId });

    await caller.projects.setStatus({
      projectId: project.id,
      status: 'in_progress',
    });
    await expect(
      caller.projects.setStatus({ projectId: project.id, status: 'dropped' }),
    ).rejects.toMatchObject({ cause: { statusCode: 400 } });

    const reason = await postUpdate('The site was sold. We stop here.');
    const dropped = await caller.projects.setStatus({
      projectId: project.id,
      status: 'dropped',
      postId: reason.id,
    });

    expect(dropped).toEqual({
      id: project.id,
      status: defaultProjectStatus('dropped'),
      onHold: false,
      statusUpdatedAt: expect.any(String),
    });
    expect(await caller.projects.get({ slug: project.slug })).toMatchObject({
      status: defaultProjectStatus('dropped'),
      onHold: false,
      phase: defaultProjectStatus('in_progress'),
      statusReason: 'The site was sold.',
    });
    const { items: droppedItems } = await caller.projects.list({
      stewardProfileId: steward.profileId,
      statusKinds: ['dropped'],
    });
    expect(droppedItems.map(({ id }) => id)).toEqual([project.id]);

    const again = await postUpdate('Still stopped.');
    await expect(
      caller.projects.setStatus({
        projectId: project.id,
        status: 'dropped',
        postId: again.id,
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 409 } });
    await expect(
      caller.projects.setStatus({
        projectId: project.id,
        status: 'on_hold',
        postId: again.id,
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 409 } });

    const restart = await postUpdate('A new site was found.');
    const moved = await caller.projects.setStatus({
      projectId: project.id,
      status: 'complete',
      postId: restart.id,
    });

    expect(moved).toMatchObject({
      status: defaultProjectStatus('complete'),
      onHold: false,
    });
    expect(await caller.projects.get({ slug: project.slug })).toMatchObject({
      status: defaultProjectStatus('complete'),
      phase: defaultProjectStatus('complete'),
      previousPhase: defaultProjectStatus('in_progress'),
    });
  });

  it('drops a project on hold, which ends the hold', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');
    const setWithUpdate = async (status: string) => {
      const post = await caller.posts.createPost({
        content: `Now ${status}.`,
        profileId: project.profileId,
      });
      return caller.projects.setStatus({
        projectId: project.id,
        status,
        postId: post.id,
      });
    };

    await setWithUpdate('on_hold');
    const dropped = await setWithUpdate('dropped');

    expect(dropped).toMatchObject({
      status: defaultProjectStatus('dropped'),
      onHold: false,
    });
    expect(await caller.projects.get({ slug: project.slug })).toMatchObject({
      status: defaultProjectStatus('dropped'),
      onHold: false,
      phase: defaultProjectStatus('not_started'),
    });
  });

  it('keeps the status and clears the link when its update is deleted', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');
    const update = await caller.posts.createPost({
      content: 'Done.',
      profileId: project.profileId,
    });
    await caller.projects.setStatus({
      projectId: project.id,
      status: 'complete',
      postId: update.id,
    });

    await db.delete(posts).where(eq(posts.id, update.id));

    expect(await statusRowsOf(project.profileId)).toEqual([
      expect.objectContaining({ status: 'complete', postId: null }),
    ]);
    expect(await caller.projects.get({ slug: project.slug })).toMatchObject({
      status: defaultProjectStatus('complete'),
    });
  });
});

// Not concurrent: each test's `beforeEach` clears the PostHog mock.
describe('project status analytics', () => {
  it('sends project_status_changed for a change and nothing for a no-op', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');
    const update = await caller.posts.createPost({
      content: 'Work started.',
      profileId: project.profileId,
    });

    await caller.projects.setStatus({
      projectId: project.id,
      status: 'in_progress',
      postId: update.id,
    });
    await caller.projects.setStatus({
      projectId: project.id,
      status: 'in_progress',
    });

    await vi.waitFor(() =>
      expect(mockCapture).toHaveBeenCalledWith({
        distinctId: steward.admin.id,
        event: 'project_status_changed',
        properties: {
          project_id: project.id,
          profile_id: project.profileId,
          status: 'in_progress',
          previous_status: 'not_started',
          has_post: true,
        },
      }),
    );
    expect(
      mockCapture.mock.calls.filter(
        ([event]) =>
          event?.event === 'project_status_changed' &&
          event.properties?.project_id === project.id,
      ),
    ).toHaveLength(1);
  });
});
