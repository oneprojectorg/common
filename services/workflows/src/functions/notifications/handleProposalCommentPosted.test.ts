import { InngestTestEngine } from '@inngest/test';
import {
  createAutomatedFlag,
  createPost,
  updateNotificationPreferences,
} from '@op/common';
import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import {
  activities,
  eventOutbox,
  moderationFlags,
  notifications,
} from '@op/db/schema';
import { Events } from '@op/events';
import { eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { handleProposalCommentPosted } from './handleProposalCommentPosted';

type OnTestFinished = (fn: () => void | Promise<void>) => void;

const seedCommentOnMemberProposal = async (
  task: { id: string },
  onTestFinished: OnTestFinished,
  { authorComments = false }: { authorComments?: boolean } = {},
) => {
  const testData = new TestDecisionsDataManager(task.id, onTestFinished);
  const setup = await testData.createDecisionSetup({
    instanceCount: 1,
    grantAccess: true,
  });
  const author = await testData.createMemberUser({
    organization: setup.organization,
    instanceProfileIds: [setup.instance.profileId],
  });
  const proposal = await testData.createProposal({
    userEmail: author.email,
    processInstanceId: setup.instance.instance.id,
    proposalData: { title: `Preference target ${task.id}` },
  });
  const post = await createPost({
    content: 'A comment from someone else',
    attachmentIds: [],
    profileId: proposal.profileId,
    proposalId: proposal.id,
    authUserId: authorComments ? author.authUserId : setup.user.id,
  });
  const [outboxRow] = await db
    .select()
    .from(eventOutbox)
    .where(sql`${eventOutbox.payload}->>'postId' = ${post.id}`);
  if (!outboxRow) {
    throw new Error('Seed failed: no outbox row for the comment');
  }

  onTestFinished(async () => {
    await db
      .delete(activities)
      .where(eq(activities.idempotencyKey, outboxRow.id));
    await db.delete(eventOutbox).where(eq(eventOutbox.id, outboxRow.id));
  });

  const event = {
    id: outboxRow.id,
    name: Events.proposalCommentPosted.name,
    data: Events.proposalCommentPosted.schema.parse(outboxRow.payload),
  };

  return { author, event, postId: post.id };
};

describe.concurrent('handleProposalCommentPosted', () => {
  it('emails the proposal author by default', async ({
    task,
    onTestFinished,
  }) => {
    const { author, event } = await seedCommentOnMemberProposal(
      task,
      onTestFinished,
    );

    const { result } = await new InngestTestEngine({
      function: handleProposalCommentPosted,
    }).executeStep('get-email-recipients', { events: [event] });

    expect(result).toEqual([
      { authUserId: author.authUserId, email: author.email },
    ]);
  });

  it('does not email an author who turned off proposal and comment emails', async ({
    task,
    onTestFinished,
  }) => {
    const { author, event } = await seedCommentOnMemberProposal(
      task,
      onTestFinished,
    );
    await updateNotificationPreferences({
      authUserId: author.authUserId,
      patch: { proposalsAndComments: { email: false } },
    });

    const { result } = await new InngestTestEngine({
      function: handleProposalCommentPosted,
    }).executeStep('get-email-recipients', { events: [event] });

    expect(result).toEqual([]);
  });

  it('records an in-app notification and hands the email to the send step', async ({
    task,
    onTestFinished,
  }) => {
    const { author, event } = await seedCommentOnMemberProposal(
      task,
      onTestFinished,
    );

    const { result } = await new InngestTestEngine({
      function: handleProposalCommentPosted,
      steps: [{ id: 'send-emails', handler: () => ({ sent: 1 }) }],
    }).execute({ events: [event] });

    expect(result).toEqual({
      message: '1 proposal comment notification(s) sent',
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
      steps: [{ id: 'send-emails', handler: () => ({ sent: 1 }) }],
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

const notificationsFor = async (authUserId: string, idempotencyKey: string) =>
  db
    .select({ id: notifications.id })
    .from(notifications)
    .innerJoin(activities, eq(notifications.activityId, activities.id))
    .where(
      sql`${notifications.authUserId} = ${authUserId} and ${activities.idempotencyKey} = ${idempotencyKey}`,
    );
