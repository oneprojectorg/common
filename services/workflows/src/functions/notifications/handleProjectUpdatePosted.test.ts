import { InngestTestEngine } from '@inngest/test';
import { createAutomatedFlag, createPost } from '@op/common';
import { db } from '@op/db/client';
import { activities, moderationFlags, posts } from '@op/db/schema';
import { Events } from '@op/events';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { seedDecisionUpdate } from '../../../testing/postComment';
import {
  getPersonProfileId,
  listOutboxRowsForPost,
  seedFollowedProject,
} from '../../../testing/projectUpdate';
import { notificationsFor } from '../../../testing/proposalComment';
import { handleProjectUpdatePosted } from './handleProjectUpdatePosted';

type PostedEvent = Awaited<
  ReturnType<Awaited<ReturnType<typeof seedFollowedProject>>['postUpdate']>
>['event'];

const run = (event: PostedEvent) =>
  new InngestTestEngine({
    function: handleProjectUpdatePosted,
    steps: [{ id: 'request-email', handler: () => ({ ids: [] }) }],
  }).execute({ events: [event] });

describe.concurrent('handleProjectUpdatePosted', () => {
  it('notifies each person and each organization Admin that follows the project, once', async ({
    task,
    onTestFinished,
  }) => {
    const { follower, followingOrganization, postUpdate } =
      await seedFollowedProject(task, onTestFinished);
    const { event } = await postUpdate();

    const { result } = await run(event);

    expect(result).toEqual({
      message: '2 project update notification(s) recorded; email requested',
    });
    expect(await notificationsFor(follower.id, event.id)).toHaveLength(1);
    expect(
      await notificationsFor(followingOrganization.admin.id, event.id),
    ).toHaveLength(1);
    expect(
      await notificationsFor(followingOrganization.member.id, event.id),
    ).toEqual([]);
  });

  it('records what the bell renders and links to the project', async ({
    task,
    onTestFinished,
  }) => {
    const { project, postUpdate } = await seedFollowedProject(
      task,
      onTestFinished,
    );
    const { event, postId } = await postUpdate({ content: 'Ten trees in' });

    await run(event);

    const [activity] = await db
      .select()
      .from(activities)
      .where(eq(activities.idempotencyKey, event.id));
    expect(activity).toMatchObject({
      verb: Events.projectUpdatePosted.name,
      objectType: 'post',
      objectId: postId,
      targetType: 'profile',
      targetId: project.profileId,
      snapshot: {
        authorName: expect.any(String),
        projectName: project.name,
        projectSlug: project.slug,
        updateExcerpt: 'Ten trees in',
      },
    });
    expect(activity?.actorId).toBe(event.data.authorProfileId);
  });

  it('does not notify a person who does not follow the project', async ({
    task,
    onTestFinished,
  }) => {
    const { nonFollower, postUpdate } = await seedFollowedProject(
      task,
      onTestFinished,
    );
    const { event } = await postUpdate();

    await run(event);

    expect(await notificationsFor(nonFollower.id, event.id)).toEqual([]);
  });

  it('does not notify the author, even when they follow the project', async ({
    task,
    onTestFinished,
  }) => {
    const { steward, follow, postUpdate } = await seedFollowedProject(
      task,
      onTestFinished,
    );
    await follow(await getPersonProfileId(steward.admin));
    const { event } = await postUpdate();

    await run(event);

    expect(await notificationsFor(steward.admin.id, event.id)).toEqual([]);
  });

  it('does not notify the person who posted for the organization, also when they are not its Admin', async ({
    task,
    onTestFinished,
  }) => {
    const { follower, postUpdate } = await seedFollowedProject(
      task,
      onTestFinished,
    );
    const { event } = await postUpdate();

    await run({
      ...event,
      data: { ...event.data, posterAuthUserId: follower.id },
    });

    expect(await notificationsFor(follower.id, event.id)).toEqual([]);
  });

  it('does not notify a person who unfollowed before the fan-out', async ({
    task,
    onTestFinished,
  }) => {
    const { follower, followerProfileId, unfollow, postUpdate } =
      await seedFollowedProject(task, onTestFinished);
    const { event } = await postUpdate();
    await unfollow(followerProfileId);

    await run(event);

    expect(await notificationsFor(follower.id, event.id)).toEqual([]);
  });

  it('does not notify a follower outside the walled garden', async ({
    task,
    onTestFinished,
  }) => {
    const { testData, follow, postUpdate } = await seedFollowedProject(
      task,
      onTestFinished,
    );
    const outsider = await testData.createUser({ emailDomain: 'example.com' });
    await follow(await getPersonProfileId(outsider));
    const { event } = await postUpdate();

    await run(event);

    expect(await notificationsFor(outsider.id, event.id)).toEqual([]);
  });

  it('writes the activity and the notifications once when the event runs twice', async ({
    task,
    onTestFinished,
  }) => {
    const { follower, postUpdate } = await seedFollowedProject(
      task,
      onTestFinished,
    );
    const { event } = await postUpdate();

    await run(event);
    const { result } = await run(event);

    expect(result).toEqual({
      message: '0 project update notification(s) recorded; email requested',
    });
    expect(await notificationsFor(follower.id, event.id)).toHaveLength(1);
    expect(
      await db
        .select({ id: activities.id })
        .from(activities)
        .where(eq(activities.idempotencyKey, event.id)),
    ).toHaveLength(1);
  });

  it('does not notify about an update that moderation already hides', async ({
    task,
    onTestFinished,
  }) => {
    const { follower, postUpdate } = await seedFollowedProject(
      task,
      onTestFinished,
    );
    const { event, postId } = await postUpdate();
    const { flag } = await createAutomatedFlag({
      itemType: 'post',
      itemId: postId,
    });
    onTestFinished(async () => {
      await db.delete(moderationFlags).where(eq(moderationFlags.id, flag.id));
    });

    const { result } = await run(event);

    expect(result).toEqual({
      message:
        'Moderation hides the update, or it is the reason of an archive; no notification',
    });
    expect(await notificationsFor(follower.id, event.id)).toEqual([]);
  });

  it('records nothing for an update deleted before the event runs', async ({
    task,
    onTestFinished,
  }) => {
    const { follower, postUpdate } = await seedFollowedProject(
      task,
      onTestFinished,
    );
    const { event, postId } = await postUpdate();
    await db.delete(posts).where(eq(posts.id, postId));

    const { result } = await run(event);

    expect(result).toEqual({
      message: 'Project update is gone; nothing recorded',
    });
    expect(await notificationsFor(follower.id, event.id)).toEqual([]);
  });
});

describe.concurrent('createPost outbox for a project', () => {
  it('writes one projectUpdate/posted row for a top-level update', async ({
    task,
    onTestFinished,
  }) => {
    const { project, steward } = await seedFollowedProject(
      task,
      onTestFinished,
    );
    const post = await createPost({
      content: 'An update',
      attachmentIds: [],
      profileId: project.profileId,
      authUserId: steward.admin.id,
    });
    onTestFinished(async () => {
      await db.delete(posts).where(eq(posts.id, post.id));
    });

    const rows = await listOutboxRowsForPost({
      postId: post.id,
      onTestFinished,
    });

    expect(rows.map(({ eventName }) => eventName)).toEqual([
      Events.projectUpdatePosted.name,
    ]);
    expect(rows[0]?.payload).toMatchObject({
      authorProfileId: steward.profileId,
      posterAuthUserId: steward.admin.id,
    });
  });

  it('writes only the reply event for a reply to an update', async ({
    task,
    onTestFinished,
  }) => {
    const { follower, postUpdate } = await seedFollowedProject(
      task,
      onTestFinished,
    );
    const { postId: updateId } = await postUpdate();
    const reply = await createPost({
      content: 'Great news',
      attachmentIds: [],
      parentPostId: updateId,
      authUserId: follower.id,
    });
    onTestFinished(async () => {
      await db.delete(posts).where(eq(posts.id, reply.id));
    });

    const rows = await listOutboxRowsForPost({
      postId: reply.id,
      onTestFinished,
    });

    expect(rows.map(({ eventName }) => eventName)).toEqual([
      Events.commentPosted.name,
    ]);
  });

  it('writes no project event for a decision update', async ({
    task,
    onTestFinished,
  }) => {
    const { parentPostId } = await seedDecisionUpdate(task, onTestFinished);

    const rows = await listOutboxRowsForPost({
      postId: parentPostId,
      onTestFinished,
    });

    expect(rows).toEqual([]);
  });
});
