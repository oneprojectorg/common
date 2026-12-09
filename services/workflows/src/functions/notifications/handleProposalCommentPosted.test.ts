import { InngestTestEngine } from '@inngest/test';
import { createPost, updateNotificationPreferences } from '@op/common';
import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { activities, eventOutbox } from '@op/db/schema';
import { Events } from '@op/events';
import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { handleProposalCommentPosted } from './handleProposalCommentPosted';

type OnTestFinished = (fn: () => void | Promise<void>) => void;

const seedCommentOnMemberProposal = async (
  task: { id: string },
  onTestFinished: OnTestFinished,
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
    authUserId: setup.user.id,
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

  return { author, event };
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
});
