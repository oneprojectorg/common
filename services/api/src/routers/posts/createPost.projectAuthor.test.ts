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
  it('posts an update and a reply as the only steward organization the person may post as', async ({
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
      content: 'A reply from the steward.',
      parentPostId: update.id,
    });
    expect(reply.profileId).toBe(steward.profileId);
  });

  it('keeps a reply as the person for a Member of a steward and for a follower', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const follower = await testData.createUser();
    const update = await (
      await callerFor(steward.admin)
    ).posts.createPost({
      content: 'Update to reply to.',
      profileId: project.profileId,
    });

    for (const user of [steward.member, follower]) {
      const reply = await (
        await callerFor(user)
      ).posts.createPost({
        content: 'A reply from a person.',
        parentPostId: update.id,
      });
      expect(reply.profileId).toBe(await getCurrentProfileId(user));
    }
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

  it('replies as the chosen steward when the person may post as several, and asks them to choose', async ({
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
      content: 'Update to reply to.',
      profileId: project.profileId,
      authorProfileId: steward.profileId,
    });

    await expect(
      caller.posts.createPost({
        content: 'A reply with no author.',
        parentPostId: update.id,
      }),
    ).rejects.toMatchObject(VALIDATION);

    const reply = await caller.posts.createPost({
      content: 'A reply as the second steward.',
      parentPostId: update.id,
      authorProfileId: secondSteward.profileId,
    });
    expect(reply.profileId).toBe(secondSteward.profileId);
  });

  it('refuses a reply author the person may not post as', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const otherOrganization = await testData.createStewardOrganization();
    const update = await (
      await callerFor(steward.admin)
    ).posts.createPost({
      content: 'Update to reply to.',
      profileId: project.profileId,
    });

    const memberCaller = await callerFor(steward.member);
    await expect(
      memberCaller.posts.createPost({
        content: 'A reply as a steward I only belong to.',
        parentPostId: update.id,
        authorProfileId: steward.profileId,
      }),
    ).rejects.toMatchObject(UNAUTHORIZED);

    const otherCaller = await callerFor(otherOrganization.admin);
    await expect(
      otherCaller.posts.createPost({
        content: 'A reply as an organization that is no steward.',
        parentPostId: update.id,
        authorProfileId: otherOrganization.profileId,
      }),
    ).rejects.toMatchObject(UNAUTHORIZED);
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

describe.concurrent('project status rows without an update', () => {
  const createdByOf = async ({
    profileId,
    status,
  }: {
    profileId: string;
    status: string;
  }) =>
    (
      await db
        .select({
          status: profileStatusUpdates.status,
          createdByProfileId: profileStatusUpdates.createdByProfileId,
        })
        .from(profileStatusUpdates)
        .where(eq(profileStatusUpdates.profileId, profileId))
    )
      .filter((row) => row.status === status)
      .map(({ createdByProfileId }) => createdByProfileId);

  it('names the steward organization on a phase change and a restore, as on the archive', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const caller = await callerFor(steward.admin);

    await caller.projects.setStatus({
      projectId: project.id,
      status: 'in_progress',
    });
    const reason = await caller.posts.createPost({
      content: 'The site closed.',
      profileId: project.profileId,
    });
    await caller.projects.setStatus({
      projectId: project.id,
      status: 'archived',
      postId: reason.id,
    });
    await caller.projects.restore({ projectId: project.id });

    expect(
      await createdByOf({ profileId: project.profileId, status: 'archived' }),
    ).toEqual([steward.profileId]);
    expect(
      await createdByOf({
        profileId: project.profileId,
        status: 'in_progress',
      }),
    ).toEqual([steward.profileId, steward.profileId]);
  });

  it('names the chosen steward, asks a person with several to choose, and refuses one they may not act as', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const [secondSteward, memberSteward] = await Promise.all([
      testData.addSteward({ project }),
      testData.addSteward({ project }),
    ]);
    await Promise.all([
      testData.addOrganizationMember({
        user: steward.admin,
        organizationId: secondSteward.organizationId,
        role: 'Admin',
      }),
      testData.addOrganizationMember({
        user: steward.admin,
        organizationId: memberSteward.organizationId,
        role: 'Member',
      }),
    ]);
    const caller = await callerFor(steward.admin);

    await expect(
      caller.projects.setStatus({
        projectId: project.id,
        status: 'in_progress',
      }),
    ).rejects.toMatchObject(VALIDATION);
    await expect(
      caller.projects.setStatus({
        projectId: project.id,
        status: 'in_progress',
        authorProfileId: memberSteward.profileId,
      }),
    ).rejects.toMatchObject(UNAUTHORIZED);
    await caller.projects.setStatus({
      projectId: project.id,
      status: 'in_progress',
      authorProfileId: secondSteward.profileId,
    });

    const reason = await caller.posts.createPost({
      content: 'The site closed.',
      profileId: project.profileId,
      authorProfileId: steward.profileId,
    });
    await expect(
      caller.projects.setStatus({
        projectId: project.id,
        status: 'archived',
        postId: reason.id,
        authorProfileId: secondSteward.profileId,
      }),
    ).rejects.toMatchObject(VALIDATION);
    await caller.projects.setStatus({
      projectId: project.id,
      status: 'archived',
      postId: reason.id,
    });
    await expect(
      caller.projects.restore({
        projectId: project.id,
        authorProfileId: memberSteward.profileId,
      }),
    ).rejects.toMatchObject(UNAUTHORIZED);
    await caller.projects.restore({
      projectId: project.id,
      authorProfileId: secondSteward.profileId,
    });

    expect(
      await createdByOf({
        profileId: project.profileId,
        status: 'in_progress',
      }),
    ).toEqual([secondSteward.profileId, secondSteward.profileId]);
  });

  it('names the person when they act through the project itself and may post as no steward', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project } = await testData.createProject();
    const directAdmin = await testData.addDirectMember({
      project,
      role: 'Admin',
    });
    const caller = await callerFor(directAdmin);

    await caller.projects.setStatus({
      projectId: project.id,
      status: 'in_progress',
    });

    expect(
      await createdByOf({
        profileId: project.profileId,
        status: 'in_progress',
      }),
    ).toEqual([await getCurrentProfileId(directAdmin)]);
  });
});
