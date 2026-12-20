import {
  TestProjectsDataManager,
  defaultProjectStatus,
} from '@op/common/testing';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import {
  accessTierGatingCell,
  describeAccessTierGating,
  expectFailsAccessTierGate,
  expectPassesAccessTierGate,
} from '../../test/helpers/gating';
import { createAuthenticatedCaller } from '../../test/supabase-utils';

const input = () => ({ projectId: randomUUID(), postIds: [] });

describeAccessTierGating('projects.listStatusUpdates', {
  noJwt: accessTierGatingCell(
    'rejects no-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.noJwt();
      await expectFailsAccessTierGate(
        caller.projects.listStatusUpdates(input()),
        'none',
      );
    },
  ),

  anonJwt: accessTierGatingCell(
    'rejects anon-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.anonJwt();
      await expectFailsAccessTierGate(
        caller.projects.listStatusUpdates(input()),
        'anon',
      );
    },
  ),

  userJwt: accessTierGatingCell(
    'rejects user-JWT caller at the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.userJwt();
      await expectFailsAccessTierGate(
        caller.projects.listStatusUpdates(input()),
        'user',
      );
    },
  ),

  networkJwt: accessTierGatingCell(
    'admits network-JWT caller past the access-tier gate',
    async ({ callers }) => {
      const caller = await callers.networkJwt();
      await expectPassesAccessTierGate(
        caller.projects.listStatusUpdates(input()),
      );
    },
  ),
});

describe.concurrent('projects.listStatusUpdates', () => {
  it('says which updates changed the status, and the status each other update was posted in', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const { project: otherProject } = await testData.createProject({
      steward,
    });
    const [adminCaller, readerCaller] = await Promise.all([
      createAuthenticatedCaller(steward.admin.email ?? ''),
      createAuthenticatedCaller((await testData.createUser()).email ?? ''),
    ]);
    const post = (content: string, profileId = project.profileId) =>
      adminCaller.posts.createPost({ content, profileId });

    const before = await post('Planning.');
    const move = await post('Work started.');
    await adminCaller.projects.setStatus({
      projectId: project.id,
      status: 'in_progress',
      postId: move.id,
    });
    const after = await post('Halfway.');
    const reply = await adminCaller.posts.createPost({
      content: 'A reply.',
      parentPostId: after.id,
    });
    const elsewhere = await post('Elsewhere.', otherProject.profileId);

    const { items } = await readerCaller.projects.listStatusUpdates({
      projectId: project.id,
      postIds: [before.id, move.id, after.id, reply.id, elsewhere.id],
    });

    expect(items).toEqual([
      {
        type: 'post',
        postId: after.id,
        status: defaultProjectStatus('in_progress'),
        isStatusChange: false,
        hold: null,
      },
      {
        type: 'post',
        postId: move.id,
        status: defaultProjectStatus('in_progress'),
        isStatusChange: true,
        hold: null,
      },
      {
        type: 'post',
        postId: before.id,
        status: defaultProjectStatus('not_started'),
        isStatusChange: false,
        hold: null,
      },
    ]);
  });

  it('returns no items for no post ids', async ({ task, onTestFinished }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const caller = await createAuthenticatedCaller(steward.admin.email ?? '');

    expect(
      await caller.projects.listStatusUpdates({
        projectId: project.id,
        postIds: [],
      }),
    ).toEqual({ items: [] });
  });
});
