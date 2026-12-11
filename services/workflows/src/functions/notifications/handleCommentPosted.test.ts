import { InngestTestEngine } from '@inngest/test';
import {
  createAutomatedFlag,
  getNotificationChannels,
  postCommentPostedVerb,
  recordVerbActivity,
} from '@op/common';
import { db } from '@op/db/client';
import { moderationFlags } from '@op/db/schema';
import { realtime } from '@op/realtime/server';
import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';

import {
  replyTo,
  seedDecisionUpdate,
  seedOrganizationPost,
} from '../../../testing/postComment';
import { notificationsFor } from '../../../testing/proposalComment';
import { handleCommentPosted } from './handleCommentPosted';

const run = (event: Awaited<ReturnType<typeof replyTo>>['event']) =>
  new InngestTestEngine({ function: handleCommentPosted }).execute({
    events: [event],
  });

describe.concurrent('handleCommentPosted', () => {
  it('finishes a run that recorded the activity before the context had a parent', async ({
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
    if (!event.id) {
      throw new Error('Seed failed: the event has no id');
    }
    const recorded = await recordVerbActivity({
      definition: postCommentPostedVerb,
      payload: event.data,
      idempotencyKey: event.id,
    });
    if (!recorded) {
      throw new Error('Seed failed: no activity recorded');
    }
    const { commenter, commentContent, parent } = recorded.context;
    // The flat context that the record-activity step saved before the
    // context grouped the parent post's fields.
    const flatContext = {
      commenter,
      commentContent,
      parentContent: parent.content,
      parentAuthor: parent.author,
      parentOrganization: parent.organization,
      decisionSlug: parent.decisionSlug,
      threadPostId: parent.threadPostId,
    };

    const { result } = await new InngestTestEngine({
      function: handleCommentPosted,
      steps: [
        {
          id: 'record-activity',
          handler: () => ({
            activity: recorded.activity,
            context: flatContext,
          }),
        },
      ],
    }).execute({ events: [event] });

    expect(result).toEqual({ message: '1 reply notification(s) recorded' });
    expect(await notificationsFor(author.id, event.id)).toHaveLength(1);
  });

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
