import { InngestTestEngine } from '@inngest/test';
import { createAutomatedFlag } from '@op/common';
import { db } from '@op/db/client';
import { moderationFlags } from '@op/db/schema';
import { Events } from '@op/events';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import {
  notificationsFor,
  seedCommentOnMemberProposal,
} from '../../../testing/proposalComment';
import { handleProposalCommentPosted } from './handleProposalCommentPosted';

describe.concurrent('handleProposalCommentPosted', () => {
  it('records an in-app notification and asks the email function to send', async ({
    task,
    onTestFinished,
  }) => {
    const { author, event } = await seedCommentOnMemberProposal(
      task,
      onTestFinished,
    );

    const { result, ctx } = await new InngestTestEngine({
      function: handleProposalCommentPosted,
      steps: [{ id: 'request-email', handler: () => ({ ids: [] }) }],
    }).execute({ events: [event] });

    expect(result).toEqual({
      message: '1 proposal comment notification(s) recorded; email requested',
    });
    expect(await notificationsFor(author.authUserId, event.id)).toHaveLength(1);
    expect(ctx.step.sendEvent).toHaveBeenCalledWith(
      'request-email',
      expect.objectContaining({
        name: Events.proposalCommentNotified.name,
        data: expect.objectContaining(event.data),
      }),
    );
  });

  it('resolves the recipients again for a run that saved them in the old shape', async ({
    task,
    onTestFinished,
  }) => {
    const { author, event } = await seedCommentOnMemberProposal(
      task,
      onTestFinished,
    );

    // A run that started before this deploy memoized the old step result.
    await new InngestTestEngine({
      function: handleProposalCommentPosted,
      steps: [
        { id: 'request-email', handler: () => ({ ids: [] }) },
        {
          id: 'get-recipients',
          handler: () => [
            { authUserId: author.authUserId, email: 'author@example.org' },
          ],
        },
      ],
    }).execute({ events: [event] });

    expect(await notificationsFor(author.authUserId, event.id)).toHaveLength(1);
  });

  it('writes the activity and the notification once when the event runs twice', async ({
    task,
    onTestFinished,
  }) => {
    const { author, event } = await seedCommentOnMemberProposal(
      task,
      onTestFinished,
    );
    const run = () =>
      new InngestTestEngine({
        function: handleProposalCommentPosted,
        steps: [{ id: 'request-email', handler: () => ({ ids: [] }) }],
      }).execute({ events: [event] });

    await run();
    const { result } = await run();

    expect(result).toEqual({
      message: '0 proposal comment notification(s) recorded; email requested',
    });
    expect(await notificationsFor(author.authUserId, event.id)).toHaveLength(1);
  });

  it('does not notify about a comment that moderation already hides', async ({
    task,
    onTestFinished,
  }) => {
    const { author, event, postId } = await seedCommentOnMemberProposal(
      task,
      onTestFinished,
    );
    const { flag } = await createAutomatedFlag({
      itemType: 'post',
      itemId: postId,
    });
    onTestFinished(async () => {
      await db.delete(moderationFlags).where(eq(moderationFlags.id, flag.id));
    });

    const { result } = await new InngestTestEngine({
      function: handleProposalCommentPosted,
      steps: [{ id: 'request-email', handler: () => ({ ids: [] }) }],
    }).execute({ events: [event] });

    expect(result).toEqual({
      message: 'Moderation hides the comment; no notification',
    });
    expect(await notificationsFor(author.authUserId, event.id)).toEqual([]);
  });

  it('does not notify the proposal author about their own comment', async ({
    task,
    onTestFinished,
  }) => {
    const { event } = await seedCommentOnMemberProposal(task, onTestFinished, {
      authorComments: true,
    });

    const { result } = await new InngestTestEngine({
      function: handleProposalCommentPosted,
    }).execute({ events: [event] });

    expect(result).toEqual({
      message: 'Commenter is the proposal author; no notification',
    });
  });

  it('records nothing when the comment or its proposal is gone', async () => {
    const { result } = await new InngestTestEngine({
      function: handleProposalCommentPosted,
    }).execute({
      events: [
        {
          id: randomUUID(),
          name: Events.proposalCommentPosted.name,
          data: {
            postId: randomUUID(),
            proposalId: randomUUID(),
            authorProfileId: randomUUID(),
          },
        },
      ],
    });

    expect(result).toEqual({
      message: 'Comment context is gone; nothing recorded',
    });
  });
});
