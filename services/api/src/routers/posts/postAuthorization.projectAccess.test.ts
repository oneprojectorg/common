import { TestProfileUserDataManager } from '@op/common/testing';
import { db, eq } from '@op/db/client';
import {
  EntityType,
  moderationFlags,
  postReactions,
  posts,
  postsToProfiles,
} from '@op/db/schema';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { createGatingCallers } from '../../test/helpers/gating/callers';
import { createAuthenticatedCaller } from '../../test/supabase-utils';

const createProjectProfile = async (testData: TestProfileUserDataManager) => {
  const project = await testData.createProfile({
    type: EntityType.PROJECT,
    users: { admin: 1, member: 1 },
  });
  const nonMember = await testData.createStandaloneUser();
  return { ...project, nonMember };
};

describe.concurrent('project-profile post authorization', () => {
  it('lets a project admin post an update rooted on the project', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await createProjectProfile(testData);

    const adminCaller = await createAuthenticatedCaller(adminUser.email);
    const post = await adminCaller.posts.createPost({
      content: 'First project update.',
      profileId: profile.id,
    });

    const [row] = await db
      .select({
        rootProfileId: posts.rootProfileId,
        rootPostId: posts.rootPostId,
      })
      .from(posts)
      .where(eq(posts.id, post.id));
    expect(row).toEqual({ rootProfileId: profile.id, rootPostId: null });

    const associations = await db
      .select({ profileId: postsToProfiles.profileId })
      .from(postsToProfiles)
      .where(eq(postsToProfiles.postId, post.id));
    expect(associations).toEqual([{ profileId: profile.id }]);
  });

  it('rejects a top-level update from a project member without profile UPDATE and from a non-member', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, memberUsers, nonMember } =
      await createProjectProfile(testData);
    const [member] = memberUsers;
    if (!member) {
      throw new Error('Expected a project member');
    }

    const memberCaller = await createAuthenticatedCaller(member.email);
    await expect(
      memberCaller.posts.createPost({
        content: 'Member update.',
        profileId: profile.id,
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });

    const nonMemberCaller = await createAuthenticatedCaller(nonMember.email);
    await expect(
      nonMemberCaller.posts.createPost({
        content: 'Non-member update.',
        profileId: profile.id,
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });

    const written = await db
      .select({ postId: postsToProfiles.postId })
      .from(postsToProfiles)
      .where(eq(postsToProfiles.profileId, profile.id));
    expect(written).toHaveLength(0);
  });

  it('lists project updates newest first across cursor pages for a walled-garden non-member', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser, nonMember } =
      await createProjectProfile(testData);

    const adminCaller = await createAuthenticatedCaller(adminUser.email);
    for (let i = 0; i < 3; i++) {
      await adminCaller.posts.createPost({
        content: `Update ${i}.`,
        profileId: profile.id,
      });
    }

    const nonMemberCaller = await createAuthenticatedCaller(nonMember.email);
    const firstPage = await nonMemberCaller.posts.listProfilePosts({
      profileId: profile.id,
      limit: 2,
    });
    expect(firstPage.items.map((post) => post.content)).toEqual([
      'Update 2.',
      'Update 1.',
    ]);
    expect(firstPage.next).toBeTruthy();

    const secondPage = await nonMemberCaller.posts.listProfilePosts({
      profileId: profile.id,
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
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await createProjectProfile(testData);

    const adminCaller = await createAuthenticatedCaller(adminUser.email);
    await adminCaller.posts.createPost({
      content: 'An update for the network only.',
      profileId: profile.id,
    });

    const callers = createGatingCallers(onTestFinished);
    const noJwtCaller = await callers.noJwt();
    await expect(
      noJwtCaller.posts.listProfilePosts({ profileId: profile.id, limit: 10 }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });

    const outsideCaller = await callers.userJwt();
    await expect(
      outsideCaller.posts.listProfilePosts({
        profileId: profile.id,
        limit: 10,
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
  });

  it('lets a walled-garden non-member reply to and like a project update, and rejects a reply from outside the walled garden', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser, nonMember } =
      await createProjectProfile(testData);

    const adminCaller = await createAuthenticatedCaller(adminUser.email);
    const update = await adminCaller.posts.createPost({
      content: 'Update to reply to.',
      profileId: profile.id,
    });

    const nonMemberCaller = await createAuthenticatedCaller(nonMember.email);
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
      rootProfileId: profile.id,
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
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
  });

  it('gates getPosts on a project feed and on a project thread to the walled garden', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser, nonMember } =
      await createProjectProfile(testData);

    const adminCaller = await createAuthenticatedCaller(adminUser.email);
    const update = await adminCaller.posts.createPost({
      content: 'Update with a thread.',
      profileId: profile.id,
    });
    await adminCaller.posts.createPost({
      content: 'Reply in the thread.',
      parentPostId: update.id,
    });

    const feedInput = {
      profileId: profile.id,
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
      ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
      await expect(
        deniedCaller.posts.getPosts(threadInput),
      ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
    }

    const nonMemberCaller = await createAuthenticatedCaller(nonMember.email);
    const feed = await nonMemberCaller.posts.getPosts(feedInput);
    expect(feed.items.map((post) => post.content)).toEqual([
      'Update with a thread.',
    ]);
    const thread = await nonMemberCaller.posts.getPosts(threadInput);
    expect(thread.items.map((post) => post.content)).toEqual([
      'Reply in the thread.',
    ]);
  });

  it('rejects a top-level update from a project admin outside the walled garden', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await testData.createProfile({
      type: EntityType.PROJECT,
      emailDomain: 'example.com',
    });

    const adminCaller = await createAuthenticatedCaller(adminUser.email);
    await expect(
      adminCaller.posts.createPost({
        content: 'Update from outside the walled garden.',
        profileId: profile.id,
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
  });

  it('rejects a project update that names a proposal', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await createProjectProfile(testData);

    const adminCaller = await createAuthenticatedCaller(adminUser.email);
    await expect(
      adminCaller.posts.createPost({
        content: 'Update that names a proposal.',
        profileId: profile.id,
        proposalId: randomUUID(),
      }),
    ).rejects.toMatchObject({ cause: { name: 'ValidationError' } });
  });

  it('treats a post with both the project profileId and a parentPostId as a reply that needs no profile UPDATE', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser, memberUsers } =
      await createProjectProfile(testData);
    const [member] = memberUsers;
    if (!member) {
      throw new Error('Expected a project member');
    }

    const adminCaller = await createAuthenticatedCaller(adminUser.email);
    const update = await adminCaller.posts.createPost({
      content: 'Update to reply to.',
      profileId: profile.id,
    });

    const memberCaller = await createAuthenticatedCaller(member.email);
    const reply = await memberCaller.posts.createPost({
      content: 'A reply that also names the project.',
      profileId: profile.id,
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
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser } = await createProjectProfile(testData);

    const adminCaller = await createAuthenticatedCaller(adminUser.email);
    const update = await adminCaller.posts.createPost({
      content: 'Update to translate.',
      profileId: profile.id,
    });

    const noJwtCaller = await createGatingCallers(onTestFinished).noJwt();
    await expect(
      noJwtCaller.translation.translatePost({
        postId: update.id,
        targetLocale: 'es',
      }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
  });

  it('lets a walled-garden non-member flag a project post, and rejects a caller with no JWT and a user outside the walled garden', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser, nonMember } =
      await createProjectProfile(testData);

    const adminCaller = await createAuthenticatedCaller(adminUser.email);
    const update = await adminCaller.posts.createPost({
      content: 'Update to flag.',
      profileId: profile.id,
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
      ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });
    }

    const nonMemberCaller = await createAuthenticatedCaller(nonMember.email);
    const { flagId } = await nonMemberCaller.moderation.flagItem(input);
    expect(flagId).toBeTruthy();
  });

  it('lets the project admin delete a reply by another user, and rejects a non-member deleting an update', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { profile, adminUser, nonMember } =
      await createProjectProfile(testData);

    const adminCaller = await createAuthenticatedCaller(adminUser.email);
    const update = await adminCaller.posts.createPost({
      content: 'Update to keep.',
      profileId: profile.id,
    });
    const nonMemberCaller = await createAuthenticatedCaller(nonMember.email);
    const reply = await nonMemberCaller.posts.createPost({
      content: 'Reply to remove.',
      parentPostId: update.id,
    });

    await expect(
      nonMemberCaller.organization.deletePost({ id: update.id }),
    ).rejects.toMatchObject({ cause: { name: 'UnauthorizedError' } });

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
});
