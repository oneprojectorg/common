import { InngestTestEngine } from '@inngest/test';
import { createAutomatedFlag, getNotificationChannels } from '@op/common';
import { db } from '@op/db/client';
import { activities, moderationFlags, profiles } from '@op/db/schema';
import { realtime } from '@op/realtime/server';
import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';

import {
  replyTo,
  seedDecisionUpdate,
  seedOrganizationPost,
} from '../../../testing/postComment';
import { seedFollowedProject } from '../../../testing/projectUpdate';
import { notificationsFor } from '../../../testing/proposalComment';
import { handleCommentPosted } from './handleCommentPosted';

const run = (event: Awaited<ReturnType<typeof replyTo>>['event']) =>
  new InngestTestEngine({ function: handleCommentPosted }).execute({
    events: [event],
  });

const snapshotOf = async (idempotencyKey: string) => {
  const [activity] = await db
    .select({ snapshot: activities.snapshot })
    .from(activities)
    .where(eq(activities.idempotencyKey, idempotencyKey));
  return activity?.snapshot;
};

describe.concurrent('handleCommentPosted', () => {
  it('notifies the author of the parent post', async ({
    task,
    onTestFinished,
  }) => {
    const { author, member, parentPostId } = await seedDecisionUpdate(
      task,
      onTestFinished,
    );
    const { event } = await replyTo({
      parentPostId,
      authUserId: member.authUserId,
      content: 'Count me in',
      onTestFinished,
    });

    const { result } = await run(event);

    expect(result).toEqual({ message: '1 reply notification(s) recorded' });
    expect(await notificationsFor(author.id, event.id)).toHaveLength(1);
    expect(await snapshotOf(event.id)).toMatchObject({
      decisionSlug: expect.any(String),
      projectName: null,
      projectSlug: null,
    });
  });

  it('writes the activity and the notification once when the event runs twice', async ({
    task,
    onTestFinished,
  }) => {
    const { author, member, parentPostId } = await seedDecisionUpdate(
      task,
      onTestFinished,
    );
    const { event } = await replyTo({
      parentPostId,
      authUserId: member.authUserId,
      content: 'Count me in',
      onTestFinished,
    });

    await run(event);
    const { result } = await run(event);

    expect(result).toEqual({ message: '0 reply notification(s) recorded' });
    expect(await notificationsFor(author.id, event.id)).toHaveLength(1);
  });

  it('does not notify the author about a reply to their own post', async ({
    task,
    onTestFinished,
  }) => {
    const { author, parentPostId } = await seedDecisionUpdate(
      task,
      onTestFinished,
    );
    const { event } = await replyTo({
      parentPostId,
      authUserId: author.id,
      content: 'Adding the time: 9am',
      onTestFinished,
    });

    const { result } = await run(event);

    expect(result).toEqual({
      message: 'Commenter wrote the parent post; no notification',
    });
    expect(await notificationsFor(author.id, event.id)).toEqual([]);
  });

  it('does not notify about a reply that moderation already hides', async ({
    task,
    onTestFinished,
  }) => {
    const { author, member, parentPostId } = await seedDecisionUpdate(
      task,
      onTestFinished,
    );
    const { event, postId } = await replyTo({
      parentPostId,
      authUserId: member.authUserId,
      content: 'Count me in',
      onTestFinished,
    });
    const { flag } = await createAutomatedFlag({
      itemType: 'post',
      itemId: postId,
    });
    onTestFinished(async () => {
      await db.delete(moderationFlags).where(eq(moderationFlags.id, flag.id));
    });

    const { result } = await run(event);

    expect(result).toEqual({
      message: 'Moderation hides the reply; no notification',
    });
    expect(await notificationsFor(author.id, event.id)).toEqual([]);
  });

  it('notifies the organization admins about a reply to an organization post', async ({
    task,
    onTestFinished,
  }) => {
    const { admin, member, parentPostId } = await seedOrganizationPost(
      task,
      onTestFinished,
    );
    const { event } = await replyTo({
      parentPostId,
      authUserId: member.authUserId,
      content: 'I can bring gloves',
      onTestFinished,
    });

    await run(event);

    expect(await notificationsFor(admin.authUserId, event.id)).toHaveLength(1);
    expect(await notificationsFor(member.authUserId, event.id)).toEqual([]);
    expect(await snapshotOf(event.id)).toMatchObject({
      organizationSlug: expect.any(String),
      projectName: null,
      projectSlug: null,
    });
  });

  it('does not notify an organization admin about their own reply', async ({
    task,
    onTestFinished,
  }) => {
    const { admin, parentPostId } = await seedOrganizationPost(
      task,
      onTestFinished,
    );
    const { event } = await replyTo({
      parentPostId,
      authUserId: admin.authUserId,
      content: 'Thanks, everyone',
      onTestFinished,
    });

    const { result } = await run(event);

    expect(result).toEqual({ message: 'No recipients' });
    expect(await notificationsFor(admin.authUserId, event.id)).toEqual([]);
  });
});

describe('handleCommentPosted realtime', () => {
  it("refreshes the parent author's bell after the notification is written", async ({
    task,
    onTestFinished,
  }) => {
    vi.stubEnv('REALTIME_CHANNEL_SECRET', 'test-channel-secret');
    const publishMany = vi
      .spyOn(realtime, 'publishMany')
      .mockResolvedValue(undefined);
    onTestFinished(() => {
      publishMany.mockRestore();
      vi.unstubAllEnvs();
    });
    const { author, member, parentPostId } = await seedDecisionUpdate(
      task,
      onTestFinished,
    );
    const { event } = await replyTo({
      parentPostId,
      authUserId: member.authUserId,
      content: 'Count me in',
      onTestFinished,
    });

    await run(event);

    expect(publishMany).toHaveBeenCalledWith(
      getNotificationChannels({ authUserIds: [author.id] }),
      { mutationId: expect.any(String) },
    );
  });
});

describe.concurrent('handleCommentPosted on a project', () => {
  it('records no notification when a steward replies to its own update as the organization', async ({
    task,
    onTestFinished,
  }) => {
    const { steward, postUpdate } = await seedFollowedProject(
      task,
      onTestFinished,
    );
    const { postId } = await postUpdate();
    const { event } = await replyTo({
      parentPostId: postId,
      authUserId: steward.admin.id,
      content: 'Thanks for asking',
      onTestFinished,
    });

    const { result } = await run(event);

    expect(event.data).toMatchObject({
      authorProfileId: steward.profileId,
      posterAuthUserId: steward.admin.id,
    });
    expect(result).toEqual({
      message: 'Commenter wrote the parent post; no notification',
    });
    expect(await notificationsFor(steward.admin.id, event.id)).toEqual([]);
  });

  it('names the co-steward that replies and notifies the Admins of the organization that posted the update', async ({
    task,
    onTestFinished,
  }) => {
    const { testData, project, steward, postUpdate } =
      await seedFollowedProject(task, onTestFinished);
    const coSteward = await testData.addSteward({ project });
    const { postId } = await postUpdate();
    const { event } = await replyTo({
      parentPostId: postId,
      authUserId: coSteward.admin.id,
      content: 'We can help on Saturday',
      onTestFinished,
    });

    await run(event);

    const [coStewardProfile] = await db
      .select({ name: profiles.name })
      .from(profiles)
      .where(eq(profiles.id, coSteward.profileId));
    const [activity] = await db
      .select()
      .from(activities)
      .where(eq(activities.idempotencyKey, event.id));
    expect(activity).toMatchObject({
      actorId: coSteward.profileId,
      snapshot: { commenterName: coStewardProfile?.name },
    });
    expect(await notificationsFor(steward.admin.id, event.id)).toHaveLength(1);
    expect(await notificationsFor(coSteward.admin.id, event.id)).toEqual([]);
  });

  it('does not notify the person who replied for the organization', async ({
    task,
    onTestFinished,
  }) => {
    const { testData, project, steward, postUpdate } =
      await seedFollowedProject(task, onTestFinished);
    const coSteward = await testData.addSteward({ project });
    const { postId } = await postUpdate();
    const { event } = await replyTo({
      parentPostId: postId,
      authUserId: coSteward.admin.id,
      content: 'We can help on Saturday',
      onTestFinished,
    });

    await run({
      ...event,
      data: { ...event.data, posterAuthUserId: steward.admin.id },
    });

    expect(await notificationsFor(steward.admin.id, event.id)).toEqual([]);
  });

  it("notifies the Admins of the organization that posted the update about a person's reply, never the replier, and names the project", async ({
    task,
    onTestFinished,
  }) => {
    const { project, steward, follower, postUpdate } =
      await seedFollowedProject(task, onTestFinished);
    const { postId } = await postUpdate();
    const { event } = await replyTo({
      parentPostId: postId,
      authUserId: follower.id,
      content: 'When do you start?',
      onTestFinished,
    });

    await run(event);

    expect(await notificationsFor(steward.admin.id, event.id)).toHaveLength(1);
    expect(await notificationsFor(steward.member.id, event.id)).toEqual([]);
    expect(await notificationsFor(follower.id, event.id)).toEqual([]);
    expect(await snapshotOf(event.id)).toMatchObject({
      commentExcerpt: 'When do you start?',
      organizationSlug: null,
      decisionSlug: null,
      projectName: project.name,
      projectSlug: project.slug,
    });
  });
});
