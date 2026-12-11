import { TestDecisionsDataManager } from '@op/common/testing';
import { db } from '@op/db/client';
import { eventOutbox, posts } from '@op/db/schema';
import { Events } from '@op/events';
import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { createPost } from './createPost';

const outboxRowsForPost = async (postId: string) =>
  db
    .select()
    .from(eventOutbox)
    .where(sql`${eventOutbox.payload}->>'postId' = ${postId}`);

const cleanOutboxRowsForPost = (
  postId: string,
  onFinished: (fn: () => void | Promise<void>) => void,
) => {
  onFinished(async () => {
    await db
      .delete(eventOutbox)
      .where(sql`${eventOutbox.payload}->>'postId' = ${postId}`);
  });
};

describe('createPost outbox write', () => {
  it('writes a proposalComment/posted outbox row with the post', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: setup.instance.instance.id,
      proposalData: { title: 'Outbox target' },
    });

    const post = await createPost({
      content: 'A comment on the proposal',
      profileId: proposal.profileId,
      proposalId: proposal.id,
      authUserId: setup.user.id,
    });
    cleanOutboxRowsForPost(post.id, onTestFinished);

    const rows = await outboxRowsForPost(post.id);

    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    expect(row.eventName).toBe(Events.proposalCommentPosted.name);
    expect(row.payload).toMatchObject({
      postId: post.id,
      proposalId: proposal.id,
    });
    expect(row.sentAt).toBeNull();
    expect(row.attempts).toBe(0);
  });

  it('writes a decision/update-posted outbox row with a decision update', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const decisionProfileId = setup.instance.instance.profileId;

    const post = await createPost({
      content: 'An update from the admins',
      profileId: decisionProfileId,
      authUserId: setup.user.id,
    });
    cleanOutboxRowsForPost(post.id, onTestFinished);

    const rows = await outboxRowsForPost(post.id);

    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    expect(row.eventName).toBe(Events.decisionUpdatePosted.name);
    expect(row.payload).toEqual({
      postId: post.id,
      targetProfileId: decisionProfileId,
      authorProfileId: post.profileId,
    });
    expect(row.sentAt).toBeNull();
  });

  it('writes a comment/posted outbox row with a reply', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const parent = await createPost({
      content: 'An update from the admins',
      profileId: setup.instance.profileId,
      authUserId: setup.user.id,
    });

    const reply = await createPost({
      content: 'A reply to the update',
      parentPostId: parent.id,
      authUserId: setup.user.id,
    });
    cleanOutboxRowsForPost(reply.id, onTestFinished);

    const rows = await outboxRowsForPost(reply.id);

    expect(rows).toHaveLength(1);
    expect(rows[0]!.eventName).toBe(Events.commentPosted.name);
    expect(rows[0]!.payload).toEqual({
      postId: reply.id,
      parentPostId: parent.id,
      authorProfileId: reply.profileId,
    });
  });

  it('saves no comment when the outbox write fails', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestDecisionsDataManager(task.id, onTestFinished);
    const setup = await testData.createDecisionSetup({
      instanceCount: 1,
      grantAccess: true,
    });
    const proposal = await testData.createProposal({
      userEmail: setup.userEmail,
      processInstanceId: setup.instance.instance.id,
      proposalData: { title: `Rollback target ${task.id}` },
    });
    const content = `A comment that must roll back ${task.id}`;

    await expect(
      createPost({
        content,
        attachmentIds: [],
        profileId: proposal.profileId,
        // Postgres rejects \u0000 in jsonb, so only the outbox insert fails.
        proposalId: `${proposal.id}\u0000`,
        authUserId: setup.user.id,
      }),
    ).rejects.toThrow();

    const saved = await db
      .select({ id: posts.id })
      .from(posts)
      .where(eq(posts.content, content));
    expect(saved).toEqual([]);
  });
});
