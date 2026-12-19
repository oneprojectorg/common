import { TestProjectsDataManager } from '@op/common/testing';
import { db, eq } from '@op/db/client';
import {
  ModerationFlagStatus,
  ModerationSource,
  moderationFlags,
  postReactions,
  posts,
  postsToProfiles,
} from '@op/db/schema';
import type { User } from '@op/supabase/lib';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { createGatingCallers } from '../../test/helpers/gating/callers';
import { createAuthenticatedCaller } from '../../test/supabase-utils';

const callerFor = (user: User) => {
  if (!user.email) {
    throw new Error(`User ${user.id} has no email`);
  }
  return createAuthenticatedCaller(user.email);
};

const UNAUTHORIZED = { cause: { name: 'UnauthorizedError' } };

// Opens an active (hiding) flag the way an upheld provider verdict would.
const flagPost = (
  onTestFinished: (fn: () => void | Promise<void>) => void,
  postId: string,
) => {
  onTestFinished(async () => {
    await db.delete(moderationFlags).where(eq(moderationFlags.itemId, postId));
  });
  return db.insert(moderationFlags).values({
    itemType: 'post',
    itemId: postId,
    status: ModerationFlagStatus.FLAGGED,
    source: ModerationSource.AUTOMATED,
    reason: 'integration-test verdict',
  });
};

describe.concurrent('project-profile post authorization', () => {
  it('lets an Admin of the steward organization post an update rooted on the project, and reply to it', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();

    const adminCaller = await callerFor(steward.admin);
    const update = await adminCaller.posts.createPost({
      content: 'First project update.',
      profileId: project.profileId,
    });
    const reply = await adminCaller.posts.createPost({
      content: 'A reply from the steward.',
      parentPostId: update.id,
    });

    const [updateRow] = await db
      .select({
        rootProfileId: posts.rootProfileId,
        rootPostId: posts.rootPostId,
      })
      .from(posts)
      .where(eq(posts.id, update.id));
    expect(updateRow).toEqual({
      rootProfileId: project.profileId,
      rootPostId: null,
    });

    const associations = await db
      .select({ profileId: postsToProfiles.profileId })
      .from(postsToProfiles)
      .where(eq(postsToProfiles.postId, update.id));
    expect(associations).toEqual([{ profileId: project.profileId }]);

    const [replyRow] = await db
      .select({ rootPostId: posts.rootPostId })
      .from(posts)
      .where(eq(posts.id, reply.id));
    expect(replyRow).toEqual({ rootPostId: update.id });
  });

  it('rejects a top-level update from a Member of the steward organization, a non-member and an Admin of another organization', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [{ project, steward }, nonMember, otherOrganization] =
      await Promise.all([
        testData.createProject(),
        testData.createUser(),
        testData.createStewardOrganization(),
      ]);

    for (const user of [steward.member, nonMember, otherOrganization.admin]) {
      const caller = await callerFor(user);
      await expect(
        caller.posts.createPost({
          content: 'Update without profile UPDATE.',
          profileId: project.profileId,
        }),
      ).rejects.toMatchObject(UNAUTHORIZED);
    }

    const written = await db
      .select({ postId: postsToProfiles.postId })
      .from(postsToProfiles)
      .where(eq(postsToProfiles.profileId, project.profileId));
    expect(written).toHaveLength(0);
  });

  it('lets a Member of the steward organization reply to an update, as any walled-garden user can', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();

    const adminCaller = await callerFor(steward.admin);
    const update = await adminCaller.posts.createPost({
      content: 'Update to reply to.',
      profileId: project.profileId,
    });

    const memberCaller = await callerFor(steward.member);
    const reply = await memberCaller.posts.createPost({
      content: 'A reply from a Member of the steward.',
      parentPostId: update.id,
    });
    expect(reply.id).toBeTruthy();
  });

  it('rejects an update from a user removed from the steward organization', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const adminCaller = await callerFor(steward.admin);

    await adminCaller.posts.createPost({
      content: 'Update before removal.',
      profileId: project.profileId,
    });
    await testData.removeFromOrganization({
      user: steward.admin,
      organizationId: steward.organizationId,
    });

    await expect(
      adminCaller.posts.createPost({
        content: 'Update after removal.',
        profileId: project.profileId,
      }),
    ).rejects.toMatchObject(UNAUTHORIZED);
  });

  it('lets an Admin of either of two steward organizations post an update', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const secondSteward = await testData.addSteward({ project });

    for (const admin of [steward.admin, secondSteward.admin]) {
      const caller = await callerFor(admin);
      await expect(
        caller.posts.createPost({
          content: 'Update from a steward.',
          profileId: project.profileId,
        }),
      ).resolves.toMatchObject({ content: 'Update from a steward.' });
    }
  });

  it('lets a direct member with profile UPDATE post an update, and rejects a direct member with read only', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project } = await testData.createProject();
    const [directAdmin, directMember] = await Promise.all([
      testData.addDirectMember({ project, role: 'Admin' }),
      testData.addDirectMember({ project, role: 'Member' }),
    ]);

    const directAdminCaller = await callerFor(directAdmin);
    await expect(
      directAdminCaller.posts.createPost({
        content: 'Update from a direct Admin.',
        profileId: project.profileId,
      }),
    ).resolves.toMatchObject({ content: 'Update from a direct Admin.' });

    const directMemberCaller = await callerFor(directMember);
    await expect(
      directMemberCaller.posts.createPost({
        content: 'Update from a direct Member.',
        profileId: project.profileId,
      }),
    ).rejects.toMatchObject(UNAUTHORIZED);
  });

  it('lists project updates newest first across cursor pages for a walled-garden non-member', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [{ project, steward }, nonMember] = await Promise.all([
      testData.createProject(),
      testData.createUser(),
    ]);

    const adminCaller = await callerFor(steward.admin);
    for (let i = 0; i < 3; i++) {
      await adminCaller.posts.createPost({
        content: `Update ${i}.`,
        profileId: project.profileId,
      });
    }

    const nonMemberCaller = await callerFor(nonMember);
    const firstPage = await nonMemberCaller.posts.listProfilePosts({
      profileId: project.profileId,
      limit: 2,
    });
    expect(firstPage.items.map((post) => post.content)).toEqual([
      'Update 2.',
      'Update 1.',
    ]);
    expect(firstPage.next).toBeTruthy();

    const secondPage = await nonMemberCaller.posts.listProfilePosts({
      profileId: project.profileId,
      limit: 2,
      cursor: firstPage.next,
    });
    expect(secondPage.items.map((post) => post.content)).toEqual(['Update 0.']);
    expect(secondPage.next ?? null).toBeNull();
  });

  it('rejects listing project updates for a caller with no JWT and for a user outside the walled garden', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();

    const adminCaller = await callerFor(steward.admin);
    await adminCaller.posts.createPost({
      content: 'An update for the network only.',
      profileId: project.profileId,
    });

    const callers = createGatingCallers(onTestFinished);
    const noJwtCaller = await callers.noJwt();
    await expect(
      noJwtCaller.posts.listProfilePosts({
        profileId: project.profileId,
        limit: 10,
      }),
    ).rejects.toMatchObject(UNAUTHORIZED);

    const outsideCaller = await callers.userJwt();
    await expect(
      outsideCaller.posts.listProfilePosts({
        profileId: project.profileId,
        limit: 10,
      }),
    ).rejects.toMatchObject(UNAUTHORIZED);
  });

  it('lets a walled-garden non-member reply to and like a project update, and rejects a reply from outside the walled garden', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [{ project, steward }, nonMember] = await Promise.all([
      testData.createProject(),
      testData.createUser(),
    ]);

    const adminCaller = await callerFor(steward.admin);
    const update = await adminCaller.posts.createPost({
      content: 'Update to reply to.',
      profileId: project.profileId,
    });

    const nonMemberCaller = await callerFor(nonMember);
    const reply = await nonMemberCaller.posts.createPost({
      content: 'A reply from a non-member.',
      parentPostId: update.id,
    });
    const [replyRow] = await db
      .select({
        rootProfileId: posts.rootProfileId,
        rootPostId: posts.rootPostId,
      })
      .from(posts)
      .where(eq(posts.id, reply.id));
    expect(replyRow).toEqual({
      rootProfileId: project.profileId,
      rootPostId: update.id,
    });

    await nonMemberCaller.organization.toggleLike({ postId: update.id });
    const reactions = await db
      .select({ reactionType: postReactions.reactionType })
      .from(postReactions)
      .where(eq(postReactions.postId, update.id));
    expect(reactions).toEqual([{ reactionType: 'like' }]);

    const outsideCaller = await createGatingCallers(onTestFinished).userJwt();
    await expect(
      outsideCaller.posts.createPost({
        content: 'A reply from outside the walled garden.',
        parentPostId: update.id,
      }),
    ).rejects.toMatchObject(UNAUTHORIZED);
  });

  it('gates getPosts on a project feed and on a project thread to the walled garden', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [{ project, steward }, nonMember] = await Promise.all([
      testData.createProject(),
      testData.createUser(),
    ]);

    const adminCaller = await callerFor(steward.admin);
    const update = await adminCaller.posts.createPost({
      content: 'Update with a thread.',
      profileId: project.profileId,
    });
    await adminCaller.posts.createPost({
      content: 'Reply in the thread.',
      parentPostId: update.id,
    });

    const feedInput = {
      profileId: project.profileId,
      parentPostId: null,
      limit: 10,
      offset: 0,
      includeChildren: false,
    };
    const threadInput = {
      parentPostId: update.id,
      limit: 10,
      offset: 0,
      includeChildren: false,
    };

    const callers = createGatingCallers(onTestFinished);
    for (const deniedCaller of [
      await callers.noJwt(),
      await callers.userJwt(),
    ]) {
      await expect(
        deniedCaller.posts.getPosts(feedInput),
      ).rejects.toMatchObject(UNAUTHORIZED);
      await expect(
        deniedCaller.posts.getPosts(threadInput),
      ).rejects.toMatchObject(UNAUTHORIZED);
    }

    const nonMemberCaller = await callerFor(nonMember);
    const feed = await nonMemberCaller.posts.getPosts(feedInput);
    expect(feed.items.map((post) => post.content)).toEqual([
      'Update with a thread.',
    ]);
    const thread = await nonMemberCaller.posts.getPosts(threadInput);
    expect(thread.items.map((post) => post.content)).toEqual([
      'Reply in the thread.',
    ]);
  });

  it('rejects a top-level update from a steward Admin outside the walled garden', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const steward = await testData.createStewardOrganization({
      emailDomain: 'example.com',
    });
    const { project } = await testData.createProject({ steward });

    const adminCaller = await callerFor(steward.admin);
    await expect(
      adminCaller.posts.createPost({
        content: 'Update from outside the walled garden.',
        profileId: project.profileId,
      }),
    ).rejects.toMatchObject(UNAUTHORIZED);
  });

  it('rejects a project update that names a proposal', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();

    const adminCaller = await callerFor(steward.admin);
    await expect(
      adminCaller.posts.createPost({
        content: 'Update that names a proposal.',
        profileId: project.profileId,
        proposalId: randomUUID(),
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
  });

  it('treats a post with both the project profileId and a parentPostId as a reply that needs no profile UPDATE', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();

    const adminCaller = await callerFor(steward.admin);
    const update = await adminCaller.posts.createPost({
      content: 'Update to reply to.',
      profileId: project.profileId,
    });

    const memberCaller = await callerFor(steward.member);
    const reply = await memberCaller.posts.createPost({
      content: 'A reply that also names the project.',
      profileId: project.profileId,
      parentPostId: update.id,
    });
    const [replyRow] = await db
      .select({ rootPostId: posts.rootPostId })
      .from(posts)
      .where(eq(posts.id, reply.id));
    expect(replyRow).toEqual({ rootPostId: update.id });
  });

  it('rejects translating a project post for a caller with no JWT', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();

    const adminCaller = await callerFor(steward.admin);
    const update = await adminCaller.posts.createPost({
      content: 'Update to translate.',
      profileId: project.profileId,
    });

    const noJwtCaller = await createGatingCallers(onTestFinished).noJwt();
    await expect(
      noJwtCaller.translation.translatePost({
        postId: update.id,
        targetLocale: 'es',
      }),
    ).rejects.toMatchObject(UNAUTHORIZED);
  });

  it('lets a walled-garden non-member flag a project post, and rejects a caller with no JWT and a user outside the walled garden', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [{ project, steward }, nonMember] = await Promise.all([
      testData.createProject(),
      testData.createUser(),
    ]);

    const adminCaller = await callerFor(steward.admin);
    const update = await adminCaller.posts.createPost({
      content: 'Update to flag.',
      profileId: project.profileId,
    });
    onTestFinished(async () => {
      await db
        .delete(moderationFlags)
        .where(eq(moderationFlags.itemId, update.id));
    });
    const input = { itemType: 'post' as const, itemId: update.id };

    const callers = createGatingCallers(onTestFinished);
    for (const deniedCaller of [
      await callers.noJwt(),
      await callers.userJwt(),
    ]) {
      await expect(
        deniedCaller.moderation.flagItem(input),
      ).rejects.toMatchObject(UNAUTHORIZED);
    }

    const nonMemberCaller = await callerFor(nonMember);
    const { flagId } = await nonMemberCaller.moderation.flagItem(input);
    expect(flagId).toBeTruthy();
  });

  it('lets a steward Admin delete a reply by another user, and rejects a steward Member and a non-member', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [{ project, steward }, nonMember] = await Promise.all([
      testData.createProject(),
      testData.createUser(),
    ]);

    const adminCaller = await callerFor(steward.admin);
    const update = await adminCaller.posts.createPost({
      content: 'Update to keep.',
      profileId: project.profileId,
    });
    const nonMemberCaller = await callerFor(nonMember);
    const reply = await nonMemberCaller.posts.createPost({
      content: 'Reply to remove.',
      parentPostId: update.id,
    });

    await expect(
      nonMemberCaller.organization.deletePost({ id: update.id }),
    ).rejects.toMatchObject(UNAUTHORIZED);
    const memberCaller = await callerFor(steward.member);
    await expect(
      memberCaller.organization.deletePost({ id: reply.id }),
    ).rejects.toMatchObject(UNAUTHORIZED);

    await adminCaller.organization.deletePost({ id: reply.id });

    const remaining = await db
      .select({ id: posts.id })
      .from(posts)
      .where(eq(posts.rootPostId, update.id));
    expect(remaining).toHaveLength(0);
    const [kept] = await db
      .select({ id: posts.id })
      .from(posts)
      .where(eq(posts.id, update.id));
    expect(kept).toEqual({ id: update.id });
  });

  it('shows a flagged project reply to a steward Admin and hides it from a steward Member', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const [{ project, steward }, nonMember] = await Promise.all([
      testData.createProject(),
      testData.createUser(),
    ]);

    const adminCaller = await callerFor(steward.admin);
    const update = await adminCaller.posts.createPost({
      content: 'Update with a flagged reply.',
      profileId: project.profileId,
    });
    const nonMemberCaller = await callerFor(nonMember);
    const reply = await nonMemberCaller.posts.createPost({
      content: 'Flagged reply.',
      parentPostId: update.id,
    });
    await flagPost(onTestFinished, reply.id);

    const adminView = await adminCaller.posts.getPost({ postId: reply.id });
    expect(adminView).toMatchObject({ id: reply.id, isFlagged: true });
    const threadInput = {
      parentPostId: update.id,
      limit: 10,
      offset: 0,
      includeChildren: false,
    };
    const adminThread = await adminCaller.posts.getPosts(threadInput);
    expect(adminThread.items.map((post) => post.id)).toEqual([reply.id]);

    const memberCaller = await callerFor(steward.member);
    await expect(
      memberCaller.posts.getPost({ postId: reply.id }),
    ).rejects.toMatchObject({ cause: { name: 'NotFoundError' } });
    const memberThread = await memberCaller.posts.getPosts(threadInput);
    expect(memberThread.items).toEqual([]);
  });

  it('shows a flagged project update by another author to a steward Admin in the project feed, and lets only them flag it again', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProjectsDataManager(task.id, onTestFinished);
    const { project, steward } = await testData.createProject();
    const author = await testData.addDirectMember({ project, role: 'Admin' });

    const authorCaller = await callerFor(author);
    const update = await authorCaller.posts.createPost({
      content: 'Flagged update.',
      profileId: project.profileId,
    });
    await flagPost(onTestFinished, update.id);

    const adminCaller = await callerFor(steward.admin);
    const adminFeed = await adminCaller.posts.listProfilePosts({
      profileId: project.profileId,
      limit: 10,
    });
    expect(adminFeed.items.map((post) => post.id)).toEqual([update.id]);

    const memberCaller = await callerFor(steward.member);
    const memberFeed = await memberCaller.posts.listProfilePosts({
      profileId: project.profileId,
      limit: 10,
    });
    expect(memberFeed.items).toEqual([]);

    const input = { itemType: 'post' as const, itemId: update.id };
    await expect(memberCaller.moderation.flagItem(input)).rejects.toMatchObject(
      { cause: { name: 'NotFoundError' } },
    );
    await expect(adminCaller.moderation.flagItem(input)).resolves.toMatchObject(
      { flagId: expect.any(String) },
    );
  });
});
