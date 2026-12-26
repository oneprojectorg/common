import {
  TestDecisionsDataManager,
  TestProjectsDataManager,
  defaultProjectStatus,
} from '@op/common/testing';
import { mockCapture } from '@op/common/testing/mocks/posthog';
import { db, eq } from '@op/db/client';
import { projects } from '@op/db/schema';
import { describe, expect, it, vi } from 'vitest';

import { createAuthenticatedCaller } from '../../test/supabase-utils';

type Caller = Awaited<ReturnType<typeof createAuthenticatedCaller>>;

type TestContext = {
  task: { id: string };
  onTestFinished: (fn: () => Promise<void> | void) => void;
};

/** A project in progress, and its steward Admin's caller. */
const createStartedProject = async ({ task, onTestFinished }: TestContext) => {
  const testData = new TestProjectsDataManager(task.id, onTestFinished);
  const { project, steward } = await testData.createProject();
  const caller = await createAuthenticatedCaller(steward.admin.email ?? '');
  await caller.projects.setStatus({
    projectId: project.id,
    status: 'in_progress',
  });

  return { project, steward, caller };
};

/** Posts an update, then sets the status with it, as the composer does. */
const postWithStatus = async ({
  caller,
  project,
  status,
  content = 'An update.',
}: {
  caller: Caller;
  project: { id: string; profileId: string };
  status: string;
  content?: string;
}) => {
  const post = await caller.posts.createPost({
    content,
    profileId: project.profileId,
  });
  const result = await caller.projects.setStatus({
    projectId: project.id,
    status,
    postId: post.id,
  });

  return { post, result };
};

describe.concurrent('put a project on hold and resume it', () => {
  it('puts a project on hold with an update and keeps its phase', async (context) => {
    const { project, caller } = await createStartedProject(context);

    const { result } = await postWithStatus({
      caller,
      project,
      status: 'on_hold',
      content: 'Waiting for the permit.',
    });

    expect(result).toEqual({
      id: project.id,
      status: defaultProjectStatus('in_progress'),
      onHold: true,
      statusUpdatedAt: expect.any(String),
    });
    expect(await caller.projects.get({ slug: project.slug })).toMatchObject({
      status: defaultProjectStatus('in_progress'),
      onHold: true,
      statusUpdatedAt: result.statusUpdatedAt,
      phase: defaultProjectStatus('in_progress'),
      archive: null,
      statusReason: 'Waiting for the permit.',
    });
  });

  it('returns the first sentence of the update that set the status, and no reason for a status set without one', async (context) => {
    const { project, caller } = await createStartedProject(context);

    expect(await caller.projects.get({ slug: project.slug })).toMatchObject({
      statusReason: null,
    });

    await postWithStatus({
      caller,
      project,
      status: 'complete',
      content: 'The garden opened today! Come and see it.',
    });

    expect(await caller.projects.get({ slug: project.slug })).toMatchObject({
      statusReason: 'The garden opened today!',
    });

    await caller.projects.setStatus({
      projectId: project.id,
      status: 'in_progress',
    });

    expect(await caller.projects.get({ slug: project.slug })).toMatchObject({
      statusReason: null,
    });
  });

  it('refuses a hold without an update, a second hold, and an id outside the list', async (context) => {
    const { project, caller } = await createStartedProject(context);

    await expect(
      caller.projects.setStatus({ projectId: project.id, status: 'on_hold' }),
    ).rejects.toMatchObject({ cause: { statusCode: 400 } });

    await postWithStatus({ caller, project, status: 'on_hold' });

    await expect(
      postWithStatus({ caller, project, status: 'on_hold' }),
    ).rejects.toMatchObject({ cause: { statusCode: 409 } });
    await expect(
      caller.projects.setStatus({ projectId: project.id, status: 'paused' }),
    ).rejects.toMatchObject({ cause: { statusCode: 400 } });
  });

  it('resumes the project in its phase when the current phase is set', async (context) => {
    const { project, caller } = await createStartedProject(context);
    await postWithStatus({ caller, project, status: 'on_hold' });

    const { result } = await postWithStatus({
      caller,
      project,
      status: 'in_progress',
      content: 'The permit came.',
    });

    expect(result).toMatchObject({
      status: defaultProjectStatus('in_progress'),
      onHold: false,
    });
    expect(await caller.projects.get({ slug: project.slug })).toMatchObject({
      status: defaultProjectStatus('in_progress'),
      onHold: false,
      phase: defaultProjectStatus('in_progress'),
      statusReason: 'The permit came.',
    });
  });

  it('ends the hold when the project moves to another phase', async (context) => {
    const { project, caller } = await createStartedProject(context);
    await postWithStatus({ caller, project, status: 'on_hold' });

    const { result } = await postWithStatus({
      caller,
      project,
      status: 'complete',
    });

    expect(result).toMatchObject({
      status: defaultProjectStatus('complete'),
      onHold: false,
    });
    expect(await caller.projects.get({ slug: project.slug })).toMatchObject({
      onHold: false,
      phase: defaultProjectStatus('complete'),
      previousPhase: defaultProjectStatus('in_progress'),
    });
  });

  it('archives a project on hold, and the restore puts it back on hold', async (context) => {
    const { project, caller } = await createStartedProject(context);
    await postWithStatus({ caller, project, status: 'on_hold' });

    const { result: archived } = await postWithStatus({
      caller,
      project,
      status: 'archived',
      content: 'The site closed.',
    });
    expect(archived).toMatchObject({
      status: defaultProjectStatus('archived'),
      onHold: false,
    });

    const restored = await caller.projects.restore({ projectId: project.id });

    expect(restored).toMatchObject({
      status: defaultProjectStatus('in_progress'),
      onHold: true,
    });
    expect(await caller.projects.get({ slug: project.slug })).toMatchObject({
      status: defaultProjectStatus('in_progress'),
      onHold: true,
      phase: defaultProjectStatus('in_progress'),
      archive: null,
    });
  });

  it('lists a project on hold under its phase and kind, with the hold', async (context) => {
    const { project, steward, caller } = await createStartedProject(context);
    await postWithStatus({ caller, project, status: 'on_hold' });

    const [byPhase, byKind, otherPhase] = await Promise.all([
      caller.projects.list({
        stewardProfileId: steward.profileId,
        statuses: ['in_progress'],
      }),
      caller.projects.list({
        stewardProfileId: steward.profileId,
        statusKinds: ['in_progress'],
      }),
      caller.projects.list({
        stewardProfileId: steward.profileId,
        statuses: ['not_started'],
      }),
    ]);

    expect(byPhase.items).toEqual([
      expect.objectContaining({
        id: project.id,
        status: defaultProjectStatus('in_progress'),
        onHold: true,
      }),
    ]);
    expect(byKind.items.map(({ id }) => id)).toEqual([project.id]);
    expect(otherPhase.items).toEqual([]);
  });

  it('says in the timeline which update put the project on hold, which resumed it, and which was posted during the hold', async (context) => {
    const { project, caller } = await createStartedProject(context);
    const { post: hold } = await postWithStatus({
      caller,
      project,
      status: 'on_hold',
    });
    const during = await caller.posts.createPost({
      content: 'Still waiting.',
      profileId: project.profileId,
    });
    const { post: resume } = await postWithStatus({
      caller,
      project,
      status: 'in_progress',
    });

    const { items } = await caller.projects.listStatusUpdates({
      projectId: project.id,
      postIds: [hold.id, during.id, resume.id],
    });

    expect(items).toEqual([
      {
        type: 'post',
        postId: resume.id,
        status: defaultProjectStatus('in_progress'),
        isStatusChange: true,
        hold: 'resumed',
      },
      {
        type: 'post',
        postId: during.id,
        status: defaultProjectStatus('in_progress'),
        isStatusChange: false,
        hold: 'on_hold',
      },
      {
        type: 'post',
        postId: hold.id,
        status: defaultProjectStatus('in_progress'),
        isStatusChange: true,
        hold: 'put_on_hold',
      },
    ]);
  });

  it('adds put on hold and resumed rows to the history, newest first, and a move out of a hold is a status change', async (context) => {
    const { project, caller } = await createStartedProject(context);
    await postWithStatus({ caller, project, status: 'on_hold' });
    await postWithStatus({ caller, project, status: 'in_progress' });
    await postWithStatus({ caller, project, status: 'on_hold' });
    await postWithStatus({ caller, project, status: 'complete' });

    const { items } = await caller.projects.listHistory({
      projectId: project.id,
    });

    expect(items.map(({ type, status }) => ({ type, status }))).toEqual([
      { type: 'status_changed', status: defaultProjectStatus('complete') },
      { type: 'put_on_hold', status: null },
      { type: 'resumed', status: defaultProjectStatus('in_progress') },
      { type: 'put_on_hold', status: null },
      { type: 'status_changed', status: defaultProjectStatus('in_progress') },
      { type: 'created', status: null },
    ]);
  });

  it('counts the projects of a process on hold', async (context) => {
    const { project, caller } = await createStartedProject(context);
    const decisions = new TestDecisionsDataManager(
      context.task.id,
      context.onTestFinished,
    );
    const setup = await decisions.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const processInstanceId = setup.instance.instance.id;
    await db
      .update(projects)
      .set({ processInstanceId })
      .where(eq(projects.id, project.id));
    const processAdmin = await createAuthenticatedCaller(setup.userEmail);

    await postWithStatus({ caller, project, status: 'on_hold' });

    expect(
      await processAdmin.projects.getStatusCounts({
        processInstanceIds: [processInstanceId],
      }),
    ).toEqual({
      items: [
        expect.objectContaining({ projectCount: 1, onHoldProjectCount: 1 }),
      ],
    });
  });
});

// Not concurrent: each test's `beforeEach` clears the PostHog mock.
describe('project hold analytics', () => {
  it('sends project_status_changed with on_hold, and with on_hold as the previous status on a resume', async (context) => {
    const { project, steward, caller } = await createStartedProject(context);
    await postWithStatus({ caller, project, status: 'on_hold' });
    await postWithStatus({ caller, project, status: 'in_progress' });

    const changed = (status: string, previousStatus: string) => ({
      distinctId: steward.admin.id,
      event: 'project_status_changed',
      properties: {
        project_id: project.id,
        profile_id: project.profileId,
        status,
        previous_status: previousStatus,
        has_post: true,
      },
    });

    await vi.waitFor(() => {
      expect(mockCapture).toHaveBeenCalledWith(
        changed('on_hold', 'in_progress'),
      );
      expect(mockCapture).toHaveBeenCalledWith(
        changed('in_progress', 'on_hold'),
      );
    });
  });
});
