import { TestProfileUserDataManager } from '@op/common/testing';
import { db, eq } from '@op/db/client';
import {
  EntityType,
  postReactions,
  posts,
  postsToProfiles,
} from '@op/db/schema';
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
    // The spacing keeps postsToProfiles.createdAt strictly ordered.
    for (let i = 0; i < 3; i++) {
      await adminCaller.posts.createPost({
        content: `Update ${i}.`,
        profileId: profile.id,
      });
      await new Promise((resolve) => setTimeout(resolve, 5));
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

    const noJwtCaller = await createGatingCallers(onTestFinished).noJwt();
    await expect(noJwtCaller.posts.getPosts(feedInput)).rejects.toMatchObject({
      cause: { name: 'UnauthorizedError' },
    });
    await expect(noJwtCaller.posts.getPosts(threadInput)).rejects.toMatchObject(
      { cause: { name: 'UnauthorizedError' } },
    );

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
});
