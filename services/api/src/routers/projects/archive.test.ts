import {
  TestProjectsDataManager,
  defaultProjectStatus,
} from '@op/common/testing';
import { db, eq } from '@op/db/client';
import { posts, profileStatusUpdates } from '@op/db/schema';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../test/helpers/gating';
import { createAuthenticatedCaller } from '../../test/supabase-utils';

type Caller = Awaited<ReturnType<typeof createAuthenticatedCaller>>;

const input = () => ({ projectId: randomUUID() });

describeAccessTierGating('projects.restore', {
  noJwt: accessTierGatingCell(
    'rejects no-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.noJwt();
      await expectFailsAccessTierGate(caller.projects.restore(input()), 'none');
    },
  ),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(caller.projects.restore(input()), 'anon');
    },
  ),

  userJwt: accessTierGatingCell(
    'rejects user-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectFailsAccessTierGate(caller.projects.restore(input()), 'user');
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT caller past the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(caller.projects.restore(input()));
    },
  ),
});

const statusesOf = async (profileId: string) => {
  const rows = await db
    .select({
      status: profileStatusUpdates.status,
      postId: profileStatusUpdates.postId,
    })
    .from(profileStatusUpdates)
    .where(eq(profileStatusUpdates.profileId, profileId))
    .orderBy(profileStatusUpdates.createdAt, profileStatusUpdates.id);

  return rows;
};

/** Posts the reason, then archives with it, as the dialog does. */
const archive = async ({
  caller,
  project,
  note = 'The site closed for good.',
}: {
  caller: Caller;
  project: { id: string; profileId: string };
  note?: string;
}) => {
  const reason = await caller.posts.createPost({
    content: note,
    profileId: project.profileId,
  });
  const result = await caller.projects.setStatus({
    projectId: project.id,
    status: 'archived',
    postId: reason.id,
  });

  return { reason, result };
};

describe.concurrent('archive and restore a project', () => {
  it('archives with the reason update and keeps the phase, which get returns with the banner data', async ({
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

    const { reason, result } = await archive({ caller, project });

    expect(result).toEqual({
      id: project.id,
      status: defaultProjectStatus('archived'),
      onHold: false,
      statusUpdatedAt: expect.any(String),
    });
    expect(await caller.projects.get({ slug: project.slug })).toMatchObject({
      status: defaultProjectStatus('archived'),
      statusUpdatedAt: result.statusUpdatedAt,
      phase: defaultProjectStatus('in_progress'),
      phaseUpdatedAt: started.statusUpdatedAt,
      previousPhase: null,
      archive: {
        archivedAt: result.statusUpdatedAt,
        archivedBy: expect.objectContaining({ id: reason.profileId }),
        note: 'The site closed for good.',
      },
      statusReason: null,
    });
  });

  it('refuses an archive without the reason update', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');

    await expect(
      caller.projects.setStatus({ projectId: project.id, status: 'archived' }),
    ).rejects.toMatchObject({ cause: { statusCode: 400 } });
    expect(await statusesOf(project.profileId)).toEqual([]);
  });

  it('refuses archive and restore for a Member of the steward organization and an Admin of another organization', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [{ project, steward }, other] = await Promise.all([
      testData.createProject(),
      testData.createStewardOrganization(),
    ]);
    const [adminCaller, memberCaller, otherCaller] = await Promise.all([
      createAuthenticatedCaller(steward.admin.email ?? ''),
      createAuthenticatedCaller(steward.member.email ?? ''),
      createAuthenticatedCaller(other.admin.email ?? ''),
    ]);
    const reason = await adminCaller.posts.createPost({
      content: 'Why.',
      profileId: project.profileId,
    });

    for (const caller of [memberCaller, otherCaller]) {
      await expect(
        caller.projects.setStatus({
          projectId: project.id,
          status: 'archived',
          postId: reason.id,
        }),
      ).rejects.toMatchObject({ cause: { statusCode: 403 } });
    }
    expect(await statusesOf(project.profileId)).toEqual([]);

    await adminCaller.projects.setStatus({
      projectId: project.id,
      status: 'archived',
      postId: reason.id,
    });

    for (const caller of [memberCaller, otherCaller]) {
      await expect(
        caller.projects.restore({ projectId: project.id }),
      ).rejects.toMatchObject({ cause: { statusCode: 403 } });
    }
    expect(await statusesOf(project.profileId)).toHaveLength(1);
  });

  it('refuses a new update and a phase change while archived, and still takes a reply', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');
    const { reason } = await archive({ caller, project });

    await expect(
      caller.posts.createPost({
        content: 'One more update.',
        profileId: project.profileId,
      }),
    ).rejects.toMatchObject({ cause: { statusCode: 409 } });
    await expect(
      caller.projects.setStatus({ projectId: project.id, status: 'complete' }),
    ).rejects.toMatchObject({ cause: { statusCode: 409 } });

    const reply = await caller.posts.createPost({
      content: 'A reply to the reason.',
      parentPostId: reason.id,
    });

    expect(reply.parentPostId).toBe(reason.id);
    expect(await statusesOf(project.profileId)).toEqual([
      { status: 'archived', postId: reason.id },
    ]);
  });

  it('restores the phase the project had before the archive, and takes updates again', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');
    await caller.projects.setStatus({
      projectId: project.id,
      status: 'complete',
    });
    await archive({ caller, project });

    const restored = await caller.projects.restore({ projectId: project.id });

    expect(restored).toMatchObject({
      id: project.id,
      status: defaultProjectStatus('complete'),
    });
    expect(await caller.projects.get({ slug: project.slug })).toMatchObject({
      status: defaultProjectStatus('complete'),
      phase: defaultProjectStatus('complete'),
      archive: null,
      statusReason: null,
    });
    expect((await statusesOf(project.profileId)).at(-1)).toEqual({
      status: 'complete',
      postId: null,
    });
    await expect(
      caller.posts.createPost({
        content: 'Back at it.',
        profileId: project.profileId,
      }),
    ).resolves.toMatchObject({ profileId: expect.any(String) });
  });

  it('puts back the date and the reason of the status on a restore, and leaves the last update as it was', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');
    const update = await caller.posts.createPost({
      content: 'Work has started. The volunteers met on Saturday.',
      profileId: project.profileId,
    });
    const started = await caller.projects.setStatus({
      projectId: project.id,
      status: 'in_progress',
      postId: update.id,
    });
    const listed = async () =>
      (
        await caller.projects.list({ stewardProfileId: steward.profileId })
      ).items.find(({ id }) => id === project.id);
    const lastUpdatedAt = (await listed())?.lastUpdatedAt;

    await archive({ caller, project });
    expect((await listed())?.lastUpdatedAt).toBe(lastUpdatedAt);

    await caller.projects.restore({ projectId: project.id });

    expect(await caller.projects.get({ slug: project.slug })).toMatchObject({
      status: defaultProjectStatus('in_progress'),
      statusUpdatedAt: started.statusUpdatedAt,
      phaseUpdatedAt: started.statusUpdatedAt,
      phaseReachedDates: { in_progress: started.statusUpdatedAt },
      statusReason: 'Work has started.',
    });
    expect(await listed()).toMatchObject({
      statusUpdatedAt: started.statusUpdatedAt,
      lastUpdatedAt,
    });
  });

  it('restores a project archived with no phase set to not started', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');
    await archive({ caller, project });

    expect(
      await caller.projects.restore({ projectId: project.id }),
    ).toMatchObject({ status: defaultProjectStatus('not_started') });
    expect(await statusesOf(project.profileId)).toEqual([
      { status: 'archived', postId: expect.any(String) },
      { status: 'not_started', postId: null },
    ]);
  });

  it('treats a second archive and a second restore as no-ops', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');
    const notArchived = await caller.projects.restore({
      projectId: project.id,
    });
    const { reason, result: first } = await archive({ caller, project });

    const second = await caller.projects.setStatus({
      projectId: project.id,
      status: 'archived',
      postId: reason.id,
    });
    const firstRestore = await caller.projects.restore({
      projectId: project.id,
    });
    const secondRestore = await caller.projects.restore({
      projectId: project.id,
    });

    expect(notArchived).toEqual({
      id: project.id,
      status: defaultProjectStatus('not_started'),
      onHold: false,
      statusUpdatedAt: null,
    });
    expect(second).toEqual(first);
    expect(secondRestore).toEqual(firstRestore);
    expect(await statusesOf(project.profileId)).toHaveLength(2);
  });

  it('keeps the project archived when the reason update is deleted, and shows no reason', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');
    const { reason, result } = await archive({ caller, project });

    await caller.organization.deletePost({ id: reason.id });

    expect(await db.query.posts.findFirst({ where: { id: reason.id } })).toBe(
      undefined,
    );
    expect(await caller.projects.get({ slug: project.slug })).toMatchObject({
      status: defaultProjectStatus('archived'),
      archive: {
        archivedAt: result.statusUpdatedAt,
        archivedBy: expect.objectContaining({ id: reason.profileId }),
        note: null,
      },
    });
  });

  it('lists archived projects under the archived filter, page by page', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project: oldest, steward } = await testData.createProject();
    const { project: middle } = await testData.createProject({ steward });
    const { project: newest } = await testData.createProject({ steward });
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');
    await archive({ caller, project: oldest });
    await archive({ caller, project: newest });

    const firstPage = await caller.projects.list({
      stewardProfileId: steward.profileId,
      statuses: ['archived'],
      limit: 1,
    });
    const secondPage = await caller.projects.list({
      stewardProfileId: steward.profileId,
      statuses: ['archived'],
      limit: 1,
      cursor: firstPage.next,
    });
    const notStarted = await caller.projects.list({
      stewardProfileId: steward.profileId,
      statuses: ['not_started'],
    });

    expect(firstPage.items).toEqual([
      expect.objectContaining({
        id: newest.id,
        status: defaultProjectStatus('archived'),
      }),
    ]);
    expect(secondPage).toEqual({
      items: [
        expect.objectContaining({
          id: oldest.id,
          status: defaultProjectStatus('archived'),
        }),
      ],
      next: null,
      total: 2,
    });
    expect(notStarted.items.map(({ id }) => id)).toEqual([middle.id]);
  });

  it('places the archive and the restore in the timeline page whose dates hold them', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');
    const first = await caller.posts.createPost({
      content: 'First.',
      profileId: project.profileId,
    });
    const { reason } = await archive({ caller, project });
    const { id: restoreId } = await getRestoreRow({
      caller,
      projectId: project.id,
      profileId: project.profileId,
    });
    const last = await caller.posts.createPost({
      content: 'Last.',
      profileId: project.profileId,
    });

    // Page one holds `last`; page two holds `reason` and `first`.
    const pageOne = await caller.projects.listStatusUpdates({
      projectId: project.id,
      postIds: [last.id],
      since: last.createdAt ?? undefined,
    });
    const pageTwo = await caller.projects.listStatusUpdates({
      projectId: project.id,
      postIds: [reason.id, first.id],
      until: last.createdAt ?? undefined,
    });

    // A restore has no update, so it names the steward organization the
    // person acts as, like the archive does.
    expect(pageOne.items).toEqual([
      expect.objectContaining({ type: 'post', postId: last.id }),
    ]);
    expect(pageTwo.items).toEqual([
      {
        type: 'restored',
        id: restoreId,
        createdAt: expect.any(String),
        createdByProfile: expect.objectContaining({ id: steward.profileId }),
      },
      {
        type: 'post',
        postId: reason.id,
        status: defaultProjectStatus('archived'),
        isStatusChange: true,
        hold: null,
      },
      expect.objectContaining({ type: 'post', postId: first.id }),
    ]);

    // With the reason deleted, the archive itself takes its place.
    await db.delete(posts).where(eq(posts.id, reason.id));
    const withoutReason = await caller.projects.listStatusUpdates({
      projectId: project.id,
      postIds: [first.id],
      until: last.createdAt ?? undefined,
    });

    expect(withoutReason.items.map(({ type }) => type)).toEqual([
      'restored',
      'archived',
      'post',
    ]);
  });
});

const getRestoreRow = async ({
  caller,
  projectId,
  profileId,
}: {
  caller: Caller;
  projectId: string;
  profileId: string;
}) => {
  await caller.projects.restore({ projectId });
  const [row] = await db
    .select({ id: profileStatusUpdates.id })
    .from(profileStatusUpdates)
    .where(eq(profileStatusUpdates.profileId, profileId))
    .orderBy(profileStatusUpdates.createdAt)
    .limit(2)
    .offset(1);

  if (!row) {
    throw new Error('The restore wrote no row');
  }

  return row;
};
