import { InngestTestEngine } from '@inngest/test';
import { createAutomatedFlag, toggleLike } from '@op/common';
import { db } from '@op/db/client';
import { moderationFlags } from '@op/db/schema';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { seedDecisionUpdate } from '../../../testing/postComment';
import { likePost } from '../../../testing/postReaction';
import { notificationsFor } from '../../../testing/proposalComment';
import { handleReactionAdded } from './handleReactionAdded';

const run = (event: Awaited<ReturnType<typeof likePost>>) =>
  new InngestTestEngine({ function: handleReactionAdded }).execute({
    events: [event],
  });

describe.concurrent('handleReactionAdded', () => {
  it('notifies the author of the post', async ({ task, onTestFinished }) => {
    const { author, member, parentPostId } = await seedDecisionUpdate(
      task,
      onTestFinished,
    );
    const event = await likePost({
      postId: parentPostId,
      authUserId: member.authUserId,
      onTestFinished,
    });

    const { result } = await run(event);

    expect(result).toEqual({ message: '1 reaction notification(s) recorded' });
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
    const event = await likePost({
      postId: parentPostId,
      authUserId: member.authUserId,
      onTestFinished,
    });

    await run(event);
    const { result } = await run(event);

    expect(result).toEqual({ message: '0 reaction notification(s) recorded' });
    expect(await notificationsFor(author.id, event.id)).toHaveLength(1);
  });

  it('does not notify the author about a like on their own post', async ({
    task,
    onTestFinished,
  }) => {
    const { author, parentPostId } = await seedDecisionUpdate(
      task,
      onTestFinished,
    );
    const event = await likePost({
      postId: parentPostId,
      authUserId: author.id,
      onTestFinished,
    });

    const { result } = await run(event);

    expect(result).toEqual({
      message: 'Reactor wrote the post; no notification',
    });
    expect(await notificationsFor(author.id, event.id)).toEqual([]);
  });

  it('records nothing when the like is taken back before the event runs', async ({
    task,
    onTestFinished,
  }) => {
    const { author, member, parentPostId } = await seedDecisionUpdate(
      task,
      onTestFinished,
    );
    const event = await likePost({
      postId: parentPostId,
      authUserId: member.authUserId,
      onTestFinished,
    });
    await toggleLike({ user: { id: member.authUserId }, postId: parentPostId });

    const { result } = await run(event);

    expect(result).toEqual({ message: 'Reaction is gone; nothing recorded' });
    expect(await notificationsFor(author.id, event.id)).toEqual([]);
  });

  it('does not notify about a like on a post that moderation hides', async ({
    task,
    onTestFinished,
  }) => {
    const { author, member, parentPostId } = await seedDecisionUpdate(
      task,
      onTestFinished,
    );
    const event = await likePost({
      postId: parentPostId,
      authUserId: member.authUserId,
      onTestFinished,
    });
    const { flag } = await createAutomatedFlag({
      itemType: 'post',
      itemId: parentPostId,
    });
    onTestFinished(async () => {
      await db.delete(moderationFlags).where(eq(moderationFlags.id, flag.id));
    });

    const { result } = await run(event);

    expect(result).toEqual({
      message: 'Moderation hides the post; no notification',
    });
    expect(await notificationsFor(author.id, event.id)).toEqual([]);
  });
});
