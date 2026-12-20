import { TestProjectsDataManager } from '@op/common/testing';
import { db, eq } from '@op/db/client';
import { posts, profileStatusUpdates, users } from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { describe, expect, it } from 'vitest';

import { createAuthenticatedCaller } from '../../test/supabase-utils';

const callerFor = (user: User) => {
  if (!user.email) {
    throw new Error(`User ${user.id} has no email`);
  }
  return createAuthenticatedCaller(user.email);
};

const UNAUTHORIZED = { cause: { name: 'UnauthorizedError' } };
const VALIDATION = { cause: { name: 'ValidationError' } };

const getCurrentProfileId = async (user: User) => {
  const [row] = await db
    .select({ currentProfileId: users.currentProfileId })
    .from(users)
    .where(eq(users.authUserId, user.id));
  return row?.currentProfileId ?? null;
};

describe.concurrent('project update author', () => {
  it('posts an update as the only steward organization the person may post as, and keeps a reply as the person', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const caller = await callerFor(steward.admin);

    const { updateAuthorProfileIds } = await caller.projects.get({
      slug: project.slug,
    });
    expect(updateAuthorProfileIds).toEqual([steward.profileId]);

    const update = await caller.posts.createPost({
      content: 'Update from the steward.',
      profileId: project.profileId,
    });
    expect(update.profileId).toBe(steward.profileId);

    const reply = await caller.posts.createPost({
      content: 'A reply from the person.',
      parentPostId: update.id,
    });
    expect(reply.profileId).toBe(await getCurrentProfileId(steward.admin));
  });

  it('asks a person who may post as several stewards to choose one, and posts as the chosen one', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const secondSteward = await testData.addSteward({ project });
    await testData.addOrganizationMember({
      user: steward.admin,
      organizationId: secondSteward.organizationId,
      role: 'Admin',
    });
    const caller = await callerFor(steward.admin);

    const { updateAuthorProfileIds } = await caller.projects.get({
      slug: project.slug,
    });
    expect(updateAuthorProfileIds).toEqual([
      steward.profileId,
      secondSteward.profileId,
    ]);

    await expect(
      caller.posts.createPost({
        content: 'Update with no author.',
        profileId: project.profileId,
      }),
    ).rejects.toMatchObject(VALIDATION);

    const update = await caller.posts.createPost({
      content: 'Update as the second steward.',
      profileId: project.profileId,
      authorProfileId: secondSteward.profileId,
    });
    expect(update.profileId).toBe(secondSteward.profileId);
  });

  it('refuses an author the person may not post as: a steward where they are a Member, an organization that is no steward, and a pending steward', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const [memberSteward, otherOrganization, pendingSteward] =
      await Promise.all([
        testData.addSteward({ project }),
        testData.createStewardOrganization(),
        testData.addPendingSteward({ project }),
      ]);
    await Promise.all([
      testData.addOrganizationMember({
        user: steward.admin,
        organizationId: memberSteward.organizationId,
        role: 'Member',
      }),
      testData.addOrganizationMember({
        user: steward.admin,
        organizationId: otherOrganization.organizationId,
        role: 'Admin',
      }),
      testData.addOrganizationMember({
        user: steward.admin,
        organizationId: pendingSteward.organizationId,
        role: 'Admin',
      }),
    ]);
    const caller = await callerFor(steward.admin);

    for (const author of [memberSteward, otherOrganization, pendingSteward]) {
      await expect(
        caller.posts.createPost({
          content: 'Update as an organization I may not post as.',
          profileId: project.profileId,
          authorProfileId: author.profileId,
        }),
      ).rejects.toMatchObject(UNAUTHORIZED);
    }

    const { updateAuthorProfileIds } = await caller.projects.get({
      slug: project.slug,
    });
    expect(updateAuthorProfileIds).toEqual([steward.profileId]);
  });

  it('refuses a removed steward as an author and leaves it out of the authors the person may choose', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const removedSteward = await testData.addSteward({ project });
    await testData.addOrganizationMember({
      user: steward.admin,
      organizationId: removedSteward.organizationId,
      role: 'Admin',
    });
    const caller = await callerFor(steward.admin);
    await caller.projects.removeStewards({
      projectId: project.id,
      stewardProfileIds: [removedSteward.profileId],
    });

    const { updateAuthorProfileIds } = await caller.projects.get({
      slug: project.slug,
    });
    expect(updateAuthorProfileIds).toEqual([steward.profileId]);

    await expect(
      caller.posts.createPost({
        content: 'Update as a removed steward.',
        profileId: project.profileId,
        authorProfileId: removedSteward.profileId,
      }),
    ).rejects.toMatchObject(UNAUTHORIZED);
    const update = await caller.posts.createPost({
      content: 'Update with one author left.',
      profileId: project.profileId,
    });
    expect(update.profileId).toBe(steward.profileId);
  });

  it('refuses an update from an Admin of a pending steward only', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project } = await testData.createProject();
    const pendingSteward = await testData.addPendingSteward({ project });
    const caller = await callerFor(pendingSteward.admin);

    await expect(
      caller.posts.createPost({
        content: 'Update before accepting.',
        profileId: project.profileId,
      }),
    ).rejects.toMatchObject(UNAUTHORIZED);
  });

  it('refuses an author on a reply', async ({ task, onTestFinished }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const caller = await callerFor(steward.admin);
    const update = await caller.posts.createPost({
      content: 'Update to reply to.',
      profileId: project.profileId,
    });

    await expect(
      caller.posts.createPost({
        content: 'A reply as the steward.',
        parentPostId: update.id,
        authorProfileId: steward.profileId,
      }),
    ).rejects.toMatchObject(VALIDATION);
  });

  it('records the status change of an update as the organization that posted it', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const secondSteward = await testData.addSteward({ project });
    await testData.addOrganizationMember({
      user: steward.admin,
      organizationId: secondSteward.organizationId,
      role: 'Admin',
    });
    const caller = await callerFor(steward.admin);
    const update = await caller.posts.createPost({
      content: 'Work has started.',
      profileId: project.profileId,
      authorProfileId: secondSteward.profileId,
    });

    await caller.projects.setStatus({
      projectId: project.id,
      status: 'in_progress',
      postId: update.id,
    });

    const rows = await db
      .select({ createdByProfileId: profileStatusUpdates.createdByProfileId })
      .from(profileStatusUpdates)
      .where(eq(profileStatusUpdates.postId, update.id));
    expect(rows).toEqual([{ createdByProfileId: secondSteward.profileId }]);
  });

  it('lets an Admin of the authoring organization delete its update, and refuses a Member', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const caller = await callerFor(steward.admin);
    const update = await caller.posts.createPost({
      content: 'Update to delete.',
      profileId: project.profileId,
    });

    const memberCaller = await callerFor(steward.member);
    await expect(
      memberCaller.organization.deletePost({ id: update.id }),
    ).rejects.toMatchObject(UNAUTHORIZED);

    await caller.organization.deletePost({ id: update.id });
    expect(
      await db
        .select({ id: posts.id })
        .from(posts)
        .where(eq(posts.id, update.id)),
    ).toEqual([]);
  });
});
